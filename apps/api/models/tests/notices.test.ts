import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { AccountMeta } from "@solana/web3.js";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import { PROGRAM_ID } from "../../../../packages/lane-client/lane.cjs";
import { NOTICE_METHODS, readRules, sendNotice } from "../index.ts";

const RULES = PublicKey.findProgramAddressSync([Buffer.from("rules")], PROGRAM_ID)[0];
const BASE64 = { encoding: "base64" };
const BLOCKHASH = Keypair.generate().publicKey.toBase58();
const KEY = Keypair.generate();
const OTHER = Keypair.generate();
const ANNOUNCED = Buffer.concat([Buffer.from([7]), Buffer.alloc(64, 1)]);

const meta = (pubkey: PublicKey, isSigner: boolean, isWritable: boolean): AccountMeta => ({ pubkey, isSigner, isWritable });
const system = meta(SystemProgram.programId, false, false);
function instruction({ authority = KEY, data = ANNOUNCED, more = [system], programId = PROGRAM_ID }: { authority?: Keypair; data?: Buffer; more?: AccountMeta[]; programId?: PublicKey } = {}): TransactionInstruction {
  const keys = [meta(Keypair.generate().publicKey, false, true), meta(authority.publicKey, true, true), meta(RULES, false, false), ...more];
  return new TransactionInstruction({ programId, keys, data });
}
const announcement = () => instruction();
const retraction = () => instruction({ data: Buffer.from([8]), more: [] });
const payment = () => SystemProgram.transfer({ fromPubkey: KEY.publicKey, toPubkey: OTHER.publicKey, lamports: 1 });

function signed(instructions: TransactionInstruction[], signers: [Keypair, ...Keypair[]] = [KEY]): Buffer {
  const tx = new Transaction({ feePayer: signers[0].publicKey, recentBlockhash: BLOCKHASH }).add(...instructions);
  tx.sign(...signers);
  return tx.serialize();
}
function forged(): Buffer {
  const wire = Buffer.from(signed([announcement()]));
  wire.writeUInt8(wire.readUInt8(10) ^ 1, 10);
  return wire;
}

function rulesHeld({ authority = KEY.publicKey, bytes = 72, mark = "NLRU" }: { authority?: PublicKey | null; bytes?: number; mark?: string } = {}): Buffer {
  const data = Buffer.alloc(bytes);
  data.write(mark);
  data.writeBigUInt64LE(150n, 8);
  data.writeBigUInt64LE(2048n, 16);
  if (authority) authority.toBuffer().copy(data, 32);
  return data;
}

type Given = { rules?: Buffer | null; owner?: PublicKey; sending?: { result: string } | { error: object } | ((res: http.ServerResponse) => unknown) };
async function chainWith(t: TestContext, { rules = rulesHeld(), owner = PROGRAM_ID, sending = { result: "signature" } }: Given = {}) {
  const sent: { method: string; params: unknown[]; type: string | undefined }[] = [];
  const looked: unknown[][] = [];
  const node = http.createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const { id, method, params }: { id: unknown; method: string; params: [string, { commitment?: string }] } = JSON.parse(body);
    if (method === "getAccountInfo") {
      looked.push([params[0], params[1].commitment]);
      const value = rules && { data: [rules.toString("base64"), "base64"], owner: owner.toBase58(), lamports: 1, executable: false, rentEpoch: 0, space: rules.length };
      return res.end(JSON.stringify({ jsonrpc: "2.0", id, result: { context: { slot: 1 }, value } }));
    }
    sent.push({ method, params, type: req.headers["content-type"] });
    return typeof sending === "function" ? sending(res) : res.end(JSON.stringify({ jsonrpc: "2.0", id, ...sending }));
  });
  await new Promise<void>((resolve) => node.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    node.close();
    node.closeAllConnections();
  });
  return { connection: new Connection(`http://127.0.0.1:${(node.address() as AddressInfo).port}`), sent, looked };
}

function clockRunsOut(t: TestContext) {
  const waited: number[] = [];
  let latest: AbortController | undefined;
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    waited.push(ms);
    latest = new AbortController();
    return latest.signal;
  });
  return { waited, whenAsked: () => latest?.abort(new DOMException("too late", "TimeoutError")) };
}

test("the lane's rules are read as the chain has them now", async (t) => {
  const { connection, looked } = await chainWith(t);
  const { expirySlots, maxPositions, authority } = (await readRules(connection)) ?? {};
  assert.deepEqual([expirySlots, maxPositions, authority?.toBase58()], [150, 2048, KEY.publicKey.toBase58()]);
  assert.deepEqual(looked, [[RULES.toBase58(), "processed"]]);
});

for (const [what, held] of [["whose key is all zeros", rulesHeld({ authority: null })], ["too short to name one", rulesHeld({ bytes: 63 })], ["of the shortest length", rulesHeld({ bytes: 32 })]] as const) {
  test(`rules ${what} say that no key adds models`, async (t) => {
    const { connection } = await chainWith(t, { rules: held });
    assert.deepEqual(await readRules(connection), { expirySlots: 150, maxPositions: 2048, authority: null });
  });
}

for (const [what, chain] of [["without the account", { rules: null }], ["where another program holds it", { owner: SystemProgram.programId }], ["where it is under 32 bytes", { rules: rulesHeld({ bytes: 31 }) }], ["where it holds something else", { rules: rulesHeld({ mark: "NLXX" }) }]] as const) {
  test(`a chain ${what} has no rules, and takes no notice`, async (t) => {
    const { connection, sent } = await chainWith(t, chain);
    assert.equal(await readRules(connection), null);
    assert.deepEqual([await sendNotice(connection, [signed([announcement()]).toString("base64"), BASE64]), sent], [null, []]);
  });
}

for (const [what, make] of [["an announcement", announcement], ["the taking back of one", retraction]] as const) {
  test(`${what} signed by the key that adds models is passed on, checked against the newest block`, async (t) => {
    const { connection, sent } = await chainWith(t);
    const text = signed([make()]).toString("base64");
    assert.deepEqual(await sendNotice(connection, [text, { ...BASE64, skipPreflight: true, maxRetries: 9 }]), { result: "signature" });
    assert.deepEqual(sent, [{ method: "sendTransaction", params: [text, { encoding: "base64", preflightCommitment: "processed" }], type: "application/json" }]);
  });
}

const NOT_NOTICES: [string, () => Buffer][] = [
  ["one from another key", () => signed([instruction({ authority: OTHER })], [OTHER])],
  ["one somebody else pays for", () => signed([announcement()], [OTHER, KEY])],
  ["one another key signed too", () => signed([instruction({ more: [meta(OTHER.publicKey, true, false)] })], [KEY, OTHER])],
  ["a payment by the key", () => signed([payment()])],
  ["one with a payment beside it", () => signed([announcement(), payment()])],
  ["two at once", () => signed([announcement(), announcement()])],
  ["the handing of the key's right to another", () => signed([instruction({ data: Buffer.concat([Buffer.from([9]), Buffer.alloc(32, 1)]) })])],
  ["another call as long as an announcement", () => signed([instruction({ data: Buffer.alloc(65, 1) })])],
  ["an announcement a byte short", () => signed([instruction({ data: ANNOUNCED.subarray(0, 64) })])],
  ["an announcement a byte long", () => signed([instruction({ data: Buffer.concat([ANNOUNCED, Buffer.alloc(1)]) })])],
  ["an announcement without its last account", () => signed([instruction({ more: [] })])],
  ["a taking back with an account too many", () => signed([instruction({ data: Buffer.from([8]) })])],
  ["the same words to another program", () => signed([instruction({ programId: OTHER.publicKey })])],
  ["one whose signature is wrong", forged],
  ["bytes that aren't a transaction", () => Buffer.from("nothing")],
  ["no bytes", () => Buffer.alloc(0)],
];
for (const [what, make] of NOT_NOTICES) {
  test(`${what} isn't a notice, and never reaches the node`, async (t) => {
    const { connection, sent } = await chainWith(t);
    assert.deepEqual([await sendNotice(connection, [make().toString("base64"), BASE64]), sent], [null, []]);
  });
}

test("where no key adds models, nobody's announcement is a notice", async (t) => {
  const { connection, sent } = await chainWith(t, { rules: rulesHeld({ authority: null }) });
  assert.deepEqual([await sendNotice(connection, [signed([announcement()]).toString("base64"), BASE64]), sent], [null, []]);
});

const TEXT = signed([announcement()]).toString("base64");
for (const [what, params] of [["no params", undefined], ["null", null], ["words", "sent"], ["an empty list", []], ["a number", [7, BASE64]], ["no options", [TEXT]], ["null options", [TEXT, null]], ["another encoding", [TEXT, { encoding: "base58" }]], ["no encoding", [TEXT, {}]], ["over 1800 characters", [TEXT.padEnd(1801, "="), BASE64]]]) {
  test(`a sendTransaction with ${what} is no notice, and the chain isn't asked`, async (t) => {
    const { connection, sent, looked } = await chainWith(t);
    assert.deepEqual([await sendNotice(connection, params), sent, looked], [null, [], []]);
  });
}

test("a notice of exactly 1800 characters is still read", async (t) => {
  const { connection, sent } = await chainWith(t);
  assert.deepEqual(await sendNotice(connection, [TEXT.padEnd(1800, "="), BASE64]), { result: "signature" });
  assert.equal(sent[0]?.params[0], TEXT);
});

test("what the chain turns down is told as the chain tells it", async (t) => {
  const error = { code: -32002, message: "Blockhash not found", data: { logs: [] } };
  const { connection } = await chainWith(t, { sending: { error } });
  assert.deepEqual(await sendNotice(connection, [TEXT, BASE64]), { error });
});

test("a node that cuts off, or never answers within ten seconds, is a failure the caller sees", { timeout: 10_000 }, async (t) => {
  const cut = await chainWith(t, { sending: (res) => res.destroy() });
  await assert.rejects(sendNotice(cut.connection, [TEXT, BASE64]), { name: "TypeError" });
  const { waited, whenAsked } = clockRunsOut(t);
  const silent = await chainWith(t, { sending: whenAsked });
  await assert.rejects(sendNotice(silent.connection, [TEXT, BASE64]), { name: "TimeoutError" });
  assert.deepEqual(waited, [10_000]);
});

test("besides lookups, the key's command is let ask only for a blockhash and whether it still counts", () => {
  assert.deepEqual([...NOTICE_METHODS], ["getLatestBlockhash", "isBlockhashValid"]);
});
