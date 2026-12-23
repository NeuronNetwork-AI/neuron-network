import test from "node:test";
import assert from "node:assert/strict";
import { Keypair, SystemProgram, Transaction } from "@solana/web3.js";
import type { Connection } from "@solana/web3.js";
import type { TransactionBuilder } from "../../lane-client/sender.ts";
import { found } from "../../../tests/shared/found.ts";
import { Llm } from "../chain.ts";

type Status = { confirmationStatus: string; err: object | null } | null | undefined;
type Sending = { statusOf?: (signature: string) => Status; onSend?: (sends: number) => void; settings?: { concurrency?: number; sendsPerSecond?: number } };

const LIMIT = { timeout: 10_000 };
const QUICK = { resendMs: 40, timeoutMs: 8_000 };
const PATIENT = { resendMs: 5_000, timeoutMs: 8_000 };
const address = () => Keypair.generate().publicKey;
const LANDED = { confirmationStatus: "confirmed", err: null };
const landedAtOnce = () => LANDED;
const never = () => null;

function sender({ statusOf = landedAtOnce, onSend = () => {}, settings = {} }: Sending = {}) {
  const payer = Keypair.generate();
  const sent: { lamports: number; recentBlockhash: string | undefined }[] = [];
  const connection = {
    getLatestBlockhash: async () => ({ blockhash: address().toBase58() }),
    sendRawTransaction: async (wire: Buffer) => {
      const { recentBlockhash, instructions } = Transaction.from(wire);
      const lamports = Number(found(instructions[0]).data.readBigUInt64LE(4));
      sent.push({ lamports, recentBlockhash });
      onSend(sent.length);
      return `signature ${sent.length}`;
    },
    getSignatureStatuses: async (signatures: string[]) => ({ value: signatures.map((signature) => statusOf(signature)) }),
  };
  const llm = new Llm(connection as unknown as Connection, payer, address(), {}, { pollMs: 5, ...settings });
  const pay = (lamports: number): TransactionBuilder => () => [[SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: payer.publicKey, lamports })]];
  return { llm, sent, pay };
}

function failingOn(attempt: number, message: string) {
  return (n: number) => {
    if (n === attempt) throw new Error(message);
  };
}

test("the signatures come back in the order the transactions were given, whichever lands first", LIMIT, async () => {
  let asked = 0;
  const { llm, pay } = sender({ statusOf: (signature) => (signature === "signature 2" || ++asked > 3 ? LANDED : null) });

  assert.deepEqual(await llm.sendAll([pay(1), pay(2)], "pay", PATIENT), ["signature 1", "signature 2"]);
});

test("a dropped transaction is signed again with a new blockhash, and one that landed isn't sent twice", LIMIT, async () => {
  const { llm, sent, pay } = sender({ statusOf: (signature) => (signature === "signature 2" ? null : LANDED) });

  const signatures = await llm.sendAll([pay(1), pay(2)], "pay", QUICK);

  assert.deepEqual(signatures, ["signature 1", "signature 3"]);
  assert.deepEqual(sent.map(({ lamports }) => lamports), [1, 2, 2]);
  assert.notEqual(found(sent[2]).recentBlockhash, found(sent[1]).recentBlockhash);
});

test("a transaction only one block has seen is waited for until it is confirmed", LIMIT, async () => {
  const seen = [{ confirmationStatus: "processed", err: null }, { confirmationStatus: "processed", err: null }, { confirmationStatus: "finalized", err: null }];
  const { llm, pay } = sender({ statusOf: () => seen.shift() });

  await llm.sendAll([pay(1)], "pay", PATIENT);

  assert.deepEqual(seen, []);
});

for (const reason of ["Transaction signature verification failure", "invalid transaction: Transaction failed to sanitize accounts offsets correctly"]) {
  test(`a transaction refused for what it is isn't sent again: ${reason.slice(0, 40)}`, LIMIT, async () => {
    const { llm, sent, pay } = sender({ onSend: failingOn(1, reason) });

    await assert.rejects(llm.sendAll([pay(1)], "pay", QUICK), { message: `pay: the node refused the transaction: ${reason}` });
    assert.equal(sent.length, 1);
  });
}

test("a transaction turned away by a rate limit is sent again", LIMIT, async () => {
  const { llm, pay } = sender({ onSend: failingOn(1, "429 Too Many Requests") });

  assert.deepEqual(await llm.sendAll([pay(1)], "pay", QUICK), ["signature 2"]);
});

test("a transaction that can't be sent again still counts when its first try lands late", LIMIT, async () => {
  let tries = 0;
  const onSend = (n: number) => {
    tries = n;
    if (n > 1) throw new Error("429 Too Many Requests");
  };
  const { llm, pay } = sender({ onSend, statusOf: () => (tries > 1 ? LANDED : null) });

  assert.deepEqual(await llm.sendAll([pay(1)], "pay", QUICK), ["signature 1"]);
});

test("a transaction the node says has already landed isn't sent again", LIMIT, async () => {
  const { llm, sent, pay } = sender({ statusOf: never, onSend: failingOn(2, "this message already landed with a post-quantum attestation") });

  assert.deepEqual(await llm.sendAll([pay(1)], "pay", QUICK), ["signature 1"]);
  assert.equal(sent.length, 2);
});

test("transactions that never land are given up, with how many and the last reason", LIMIT, async () => {
  const { llm, pay } = sender({ statusOf: (signature) => (signature === "signature 1" ? LANDED : null), onSend: failingOn(2, "429 Too Many Requests") });

  await assert.rejects(llm.sendAll([pay(1), pay(2)], "pay", { resendMs: 40, timeoutMs: 60 }), { message: "pay: 1 transactions did not land (the last error sending: 429 Too Many Requests)" });
});

test("a transaction that lands and fails is told with its signature and the program's error", LIMIT, async () => {
  const { llm, pay } = sender({ statusOf: () => ({ confirmationStatus: "confirmed", err: { InstructionError: [0, { Custom: 6 }] } }) });

  await assert.rejects(llm.sendAll([pay(1)], "pay", QUICK), { message: 'pay: signature 1 failed: {"InstructionError":[0,{"Custom":6}]}' });
});

test("a question about what landed that goes unanswered is asked again, and nothing is sent twice", LIMIT, async () => {
  let asked = 0;
  const { llm, sent, pay } = sender({
    statusOf: () => {
      if (++asked === 1) throw new Error("socket hang up");
      return LANDED;
    },
  });

  await llm.sendAll([pay(1)], "pay", PATIENT);

  assert.equal(sent.length, 1);
});

test("with a limit of sends a second, transactions go out no faster", LIMIT, async () => {
  const { llm, pay } = sender({ settings: { sendsPerSecond: 20 } });
  const started = performance.now();

  await llm.sendAll([pay(1), pay(2), pay(3), pay(4)], "pay");

  assert.ok(performance.now() - started >= 190);
});
