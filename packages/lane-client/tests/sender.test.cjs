"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const bs58 = require("bs58");
const { Keypair, Transaction, SystemProgram } = require("@solana/web3.js");
const { Sender } = require("../sender.cjs");

const payer = Keypair.generate();
const CONFIRMED = { confirmationStatus: "confirmed", err: null };

const refuseWith = (reason) => {
  if (reason) throw new Error(reason);
};
const nextStatus = (statuses) => {
  const next = statuses.length ? statuses.shift() : CONFIRMED;
  if (next instanceof Error) throw next;
  return next;
};

function fakeChain({ sendErrors = [], statuses = [] } = {}) {
  const sent = [];
  const events = [];
  let blockhashes = 0;
  return {
    sent,
    events,
    async getLatestBlockhash() {
      blockhashes += 1;
      return { blockhash: bs58.encode(Buffer.alloc(32, blockhashes)) };
    },
    async sendRawTransaction(wire) {
      sent.push(Transaction.from(wire));
      events.push("send");
      refuseWith(sendErrors.shift());
      return `sig${sent.length}`;
    },
    async getSignatureStatuses([signature]) {
      const next = nextStatus(statuses);
      events.push(`${signature}:${next ? next.confirmationStatus : "none"}`);
      return { value: [next] };
    },
  };
}

const transfer = () => [[SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: payer.publicKey, lamports: 1 })]];
const senderFor = (chain, options) => new Sender(chain, payer, { pollMs: 1, timeoutMs: 2000, ...options });

for (const refusal of ["fetch failed", "429 Too Many Requests", "Blockhash not found", "503 Service Unavailable"]) {
  test(`a send refused with "${refusal}" is signed again on a newer blockhash and sent`, async () => {
    const chain = fakeChain({ sendErrors: [refusal] });

    const signature = await senderFor(chain).sendOne(transfer, "ask");

    assert.equal(signature, "sig2");
    assert.notEqual(chain.sent[1].recentBlockhash, chain.sent[0].recentBlockhash);
  });
}

test("a send the chain refuses for good is thrown at once and not sent again", async () => {
  const chain = fakeChain({ sendErrors: ["invalid instruction data"] });

  await assert.rejects(senderFor(chain).sendOne(transfer, "ask"), /invalid instruction data/);

  assert.equal(chain.sent.length, 1);
});

test("a send that is never accepted gives up with the last refusal", async () => {
  const chain = fakeChain({ sendErrors: Array(1000).fill("fetch failed") });

  await assert.rejects(senderFor(chain, { timeoutMs: 30 }).sendOne(transfer, "ask"), /^Error: fetch failed$/);
});

test("a transaction that landed and failed is thrown with its signature and reason", async () => {
  const chain = fakeChain({ statuses: [{ confirmationStatus: "confirmed", err: { InstructionError: [0, "Custom"] } }] });

  await assert.rejects(senderFor(chain).sendOne(transfer, "ask"), { message: 'ask: sig1 failed: {"InstructionError":[0,"Custom"]}' });
});

test("a transaction whose status never comes is reported as not landed", async () => {
  const chain = fakeChain({ statuses: Array(1000).fill(null) });

  await assert.rejects(senderFor(chain, { timeoutMs: 30 }).sendOne(transfer, "ask"), { message: "ask: sig1 did not land in time" });
});

test("a status that can't be asked for is asked again, without sending twice", async () => {
  const chain = fakeChain({ statuses: [new Error("fetch failed")] });

  const signature = await senderFor(chain).sendOne(transfer, "ask");

  assert.equal(signature, "sig1");
  assert.equal(chain.sent.length, 1);
});

test("a transaction only processed is waited on until it is confirmed", async () => {
  const chain = fakeChain({ statuses: [{ confirmationStatus: "processed", err: null }, { confirmationStatus: "finalized", err: null }] });

  await senderFor(chain).sendOne(transfer, "ask");

  assert.deepEqual(chain.events, ["send", "sig1:processed", "sig1:finalized"]);
});

test("the next transaction is sent only once the one before is confirmed", async () => {
  const chain = fakeChain({ statuses: [null, CONFIRMED, CONFIRMED] });

  const signatures = await senderFor(chain).sendAll([transfer, transfer], "open");

  assert.deepEqual(signatures, ["sig1", "sig2"]);
  assert.deepEqual(chain.events, ["send", "sig1:none", "sig1:confirmed", "send", "sig2:confirmed"]);
});

test("a failed transaction stops the ones after it from being sent", async () => {
  const chain = fakeChain({ statuses: [{ confirmationStatus: "confirmed", err: "AccountInUse" }] });

  await assert.rejects(senderFor(chain).sendAll([transfer, transfer], "open"), /sig1 failed/);

  assert.equal(chain.sent.length, 1);
});

test("a second signer the transaction needs signs it too", async () => {
  const chain = fakeChain();
  const other = Keypair.generate();
  const fromOther = () => [[SystemProgram.transfer({ fromPubkey: other.publicKey, toPubkey: payer.publicKey, lamports: 1 })], [other]];

  await senderFor(chain).sendOne(fromOther, "close");

  assert.equal(chain.sent[0].verifySignatures(), true);
  assert.deepEqual(chain.sent[0].signatures.map((s) => s.publicKey.toBase58()), [payer.publicKey.toBase58(), other.publicKey.toBase58()]);
});
