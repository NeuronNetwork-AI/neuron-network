// node --test packages/model/scripts/replay.test.ts

import test from "node:test";
import assert from "node:assert";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Rpc, CantReplay, cluster, check, storyOf, callsOf, parseStart, parseStep, readModel, compareSteps, compareSession, linesFor, base58, address, runHere, CLI } from "./replay.ts";
import type { Account, Fetcher, Run, Source, Start, Step, Tx } from "./replay.ts";
import type { TestContext } from "node:test";
import { found } from "./options.ts";

type StartGiven = Partial<Start>;
type More = Partial<Tx> & { session?: string; model?: string };
type StepGiven = { units: number; tokens?: number; pos: number; done?: number; lines?: string[] };
type AccountChange = { state?: number; len?: number; parts?: number; hash?: Buffer; owner?: string };
type RpcReply = number | Error | { result?: unknown; error?: { code: number; message: string } };
type StoryGiven = { start?: StartGiven; cut?: number[]; stopAfter?: number | null; order?: "session" | "byKind"; idle?: number };

const thrownBy = async (asked: Promise<unknown>) => (await asked.catch((x) => x)) as Error;
const flipBits = (bytes: Buffer, at: number, mask: number) => bytes.writeUInt8(bytes.readUInt8(at) ^ mask, at);

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** Bytes as base58, the way an RPC writes addresses and instruction data. */
function b58(buf: Buffer): string {
  let n = BigInt(`0x${buf.toString("hex") || "0"}`);
  let out = "";
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of buf) {
    if (b !== 0) break;
    out = `1${out}`;
  }
  return out;
}
const addr = (seed: string) => b58(crypto.createHash("sha256").update(seed).digest());

const PROGRAM = addr("program");
const SESSION = addr("session");
const MODEL = addr("model");
const WALLET = addr("wallet");
const SYSTEM = "11111111111111111111111111111111";
const BUDGET = "ComputeBudget111111111111111111111111111111";

/** StartSession's data, as the client sends it. */
function startData({ maxSeq = 128, temp = 0, minP = 0, seed = 7n, prompt = [1, 403, 407, 261, 378] }: StartGiven = {}): Buffer {
  const b = Buffer.alloc(19 + prompt.length * 2);
  b[0] = 3;
  b.writeUInt16LE(maxSeq, 1);
  b.writeUInt32LE(temp, 3);
  b.writeUInt32LE(minP, 7);
  b.writeBigUInt64LE(seed, 11);
  prompt.forEach((t, i) => b.writeUInt16LE(t, 19 + i * 2));
  return b;
}

let nth = 0;
/** A transaction as `cluster().transaction` returns it. */
function tx(instructions: Tx["instructions"], logs: string[], more: More = {}): Tx {
  nth += 1;
  return { signature: `sig${nth}`, slot: 1000 + nth, time: 1_700_000_000 + nth, failed: false, fee: 5000, compute: 900_000, logs, instructions, ...more };
}
const startTx = (start: StartGiven = {}, more: More = {}) =>
  tx(
    [
      { program: SYSTEM, accounts: [WALLET, more.session || SESSION], data: Buffer.from([0, 0, 0, 0]) },
      { program: PROGRAM, accounts: [more.session || SESSION, more.model || MODEL, WALLET], data: startData(start) },
    ],
    [`Program ${SYSTEM} invoke [1]`, `Program ${SYSTEM} success`, `Program ${PROGRAM} invoke [1]`, `Program ${PROGRAM} consumed 2066 of 200000 compute units`, `Program ${PROGRAM} success`],
    { fee: 10000, ...more },
  );
/** A Step and its log: the word pieces' lines, then the summary. */
const stepTx = ({ units, tokens = 0, pos, done = 0, lines = [] }: StepGiven, more: More = {}) =>
  tx(
    [
      { program: BUDGET, accounts: [], data: Buffer.from([2, 0, 0, 0, 0]) },
      { program: PROGRAM, accounts: [more.session || SESSION, more.model || MODEL], data: Buffer.from([4, 0xff, 0xff, 0, 0, 0, 0, 1, 2, 3, 4]) },
    ],
    [
      `Program ${BUDGET} invoke [1]`,
      `Program ${BUDGET} success`,
      `Program ${PROGRAM} invoke [1]`,
      ...lines.map((l) => `Program log: ${l}`),
      `Program log: units ${units} tokens ${tokens} pos ${pos} done ${done}`,
      `Program ${PROGRAM} consumed 900000 of 1400000 compute units`,
      `Program ${PROGRAM} success`,
    ],
    more,
  );

test("base58 reads addresses and instruction data, and refuses the rest", () => {
  assert.deepStrictEqual(address(SYSTEM), Buffer.alloc(32));
  const bytes = crypto.randomBytes(32);
  assert.deepStrictEqual(address(b58(bytes)), bytes);
  assert.deepStrictEqual(base58(""), Buffer.alloc(0));
  assert.deepStrictEqual(base58(b58(Buffer.from([0, 0, 4, 255, 255]))), Buffer.from([0, 0, 4, 255, 255]));
  // The model on Solana's devnet: the address the session keeps as its tag.
  assert.strictEqual(address("CutfHeMxCDB9ytiA9XrVRBepzjTmH42HPXtrpWrQJs7S").toString("hex"), "b0fd2ba8e479a98b6494709fd418e843c9725228d9a919f1a37942afc6d8c8f5");
  assert.throws(() => base58("0OIl"), CantReplay);
  assert.throws(() => address("abc"), CantReplay);
  assert.throws(() => address(undefined), CantReplay);
});

test("StartSession's data gives the session's size, how words are picked and the prompt", () => {
  const s = parseStart(startData({ maxSeq: 64, temp: 52429, minP: 6554, seed: 14021337631893266757n, prompt: [1, 5, 6] }));
  assert.deepStrictEqual(s, { maxSeq: 64, temp: 52429, minP: 6554, seed: 14021337631893266757n, prompt: [1, 5, 6] });
  assert.throws(() => parseStart(startData().subarray(0, 20)), CantReplay);
  assert.throws(() => parseStart(Buffer.from([3])), CantReplay);
});

test("a log is cut into the program's own calls, whatever a word piece says", () => {
  const other = addr("other");
  const logs = [
    `Program ${BUDGET} invoke [1]`,
    `Program ${BUDGET} success`,
    `Program ${PROGRAM} invoke [1]`,
    "Program log:  there",
    // A word piece that reads like a runtime line is still a word piece.
    `Program log: Program ${PROGRAM} success`,
    `Program ${other} invoke [2]`,
    "Program log: not ours",
    `Program ${other} success`,
    "Program log: units 3 tokens 2 pos 9 done 0",
    `Program ${PROGRAM} consumed 5 of 9 compute units`,
    `Program ${PROGRAM} success`,
    `Program ${other} invoke [1]`,
    "Program log: units 9 tokens 9 pos 9 done 9",
    `Program ${other} failed: custom program error: 0x1`,
    `Program ${PROGRAM} invoke [1]`,
    "Program log: units 0 tokens 0 pos 9 done 0",
    `Program ${PROGRAM} success`,
  ];
  assert.deepStrictEqual(callsOf(logs, PROGRAM), [[" there", `Program ${PROGRAM} success`, "units 3 tokens 2 pos 9 done 0"], ["units 0 tokens 0 pos 9 done 0"]]);
  assert.deepStrictEqual(callsOf(logs, addr("absent")), []);
  assert.deepStrictEqual(parseStep(found(callsOf(logs, PROGRAM)[0])), { units: 3, tokens: 2, pos: 9, done: 0, lines: [" there", `Program ${PROGRAM} success`] });
  assert.throws(() => parseStep([" there"]), CantReplay);
  assert.throws(() => parseStep([]), CantReplay);
});

test("a story is its last StartSession and the Steps after it", () => {
  const txs = [
    startTx({ prompt: [1, 9] }),
    stepTx({ units: 4, pos: 0 }),
    stepTx({ units: 9, pos: 3 }, { failed: true }),
    // Another session of the same program, and a transfer to the session's address.
    stepTx({ units: 2, pos: 5 }, { session: addr("another") }),
    tx([{ program: SYSTEM, accounts: [WALLET, SESSION], data: Buffer.from([2, 0, 0, 0]) }], [`Program ${SYSTEM} invoke [1]`, `Program ${SYSTEM} success`]),
    stepTx({ units: 3, tokens: 1, pos: 1, lines: [" a"] }),
  ];
  const s = storyOf(txs, SESSION);
  assert.strictEqual(s.program, PROGRAM);
  assert.strictEqual(s.model, MODEL);
  assert.strictEqual(s.authority, WALLET);
  assert.deepStrictEqual(s.start.prompt, [1, 9]);
  assert.deepStrictEqual(s.steps.map((x) => [x.signature, x.units, x.tokens, x.pos, x.lines]), [[txs[1]?.signature, 4, 0, 0, []], [txs[5]?.signature, 3, 1, 1, [" a"]]]);
  assert.deepStrictEqual([s.failed, s.starts, s.closed], [1, 1, false]);

  // Started again: the story is the second one. Closed: nothing left to compare bytes with.
  const again = [...txs, startTx({ prompt: [1, 7, 7] }), stepTx({ units: 1, pos: 0 }), tx([{ program: PROGRAM, accounts: [SESSION, WALLET, WALLET], data: Buffer.from([6]) }], [`Program ${PROGRAM} invoke [1]`, `Program ${PROGRAM} success`])];
  const s2 = storyOf(again, SESSION);
  assert.deepStrictEqual([s2.start.prompt, s2.steps.length, s2.starts, s2.closed], [[1, 7, 7], 1, 2, true]);

  // Two Steps in one transaction are two Steps.
  const two = tx(
    [1, 2].map(() => ({ program: PROGRAM, accounts: [SESSION, MODEL], data: Buffer.from([4, 1, 0, 0, 0, 0, 0]) })),
    [`Program ${PROGRAM} invoke [1]`, "Program log: units 1 tokens 0 pos 0 done 0", `Program ${PROGRAM} success`, `Program ${PROGRAM} invoke [1]`, "Program log: units 1 tokens 0 pos 0 done 0", `Program ${PROGRAM} success`],
  );
  assert.strictEqual(storyOf([startTx(), two], SESSION).steps.length, 2);
});

test("what the script can't replay is said, not guessed", () => {
  assert.throws(() => storyOf([stepTx({ units: 1, pos: 0 })], SESSION), /before any StartSession/);
  assert.throws(() => storyOf([tx([], [])], SESSION), /no StartSession/);
  assert.throws(() => storyOf([startTx(), stepTx({ units: 1, pos: 0 }, { model: addr("swapped") })], SESSION), /another model account/);
  const append = tx([{ program: PROGRAM, accounts: [SESSION, MODEL, WALLET], data: Buffer.from([8, 0, 0]) }], [`Program ${PROGRAM} invoke [1]`, `Program ${PROGRAM} success`]);
  assert.throws(() => storyOf([startTx(), append], SESSION), /is Append, and it replays StartSession and Step only/);
  const cut = stepTx({ units: 1, pos: 0 });
  cut.logs = cut.logs.filter((l) => !l.includes("units 1"));
  assert.throws(() => storyOf([startTx(), cut], SESSION), /no summary line/);
  for (const e of [() => storyOf([tx([], [])], SESSION), () => storyOf([startTx(), append], SESSION)]) assert.throws(e, CantReplay);
  // Only "there is no story here yet" is marked as something more transactions could change.
  assert.throws(() => storyOf([tx([], [])], SESSION), (e) => (e as CantReplay).none === true);
  assert.throws(() => storyOf([startTx(), append], SESSION), (e) => (e as CantReplay).none === undefined);
});

test("a word piece is logged as its text, or as its bytes when it isn't text", () => {
  assert.deepStrictEqual(linesFor(Buffer.from(" there")), [" there"]);
  assert.deepStrictEqual(linesFor(Buffer.from("a\nb")), ["a\nb"]);
  assert.deepStrictEqual(linesFor(Buffer.from("é")), ["é"]);
  assert.deepStrictEqual(linesFor(Buffer.from([0xc3])), ["<0xC3>"]);
  assert.deepStrictEqual(linesFor(Buffer.from([0x61, 0xff, 0x0a])), ["<0x61>", "<0xFF>", "<0x0A>"]);
  assert.deepStrictEqual(linesFor(Buffer.from([0xef, 0xbb, 0xbf, 0x61])), ["﻿a"]);
  assert.deepStrictEqual(linesFor(Buffer.alloc(0)), [""]);
});

/** A run of two prompt positions and three word pieces, two layers a position. */
const RUN: Pick<Run, "trace" | "pieces" | "done"> = { trace: "LLPLLPLLTLLTLLT", pieces: [" a", " b", "."].map((p) => Buffer.from(p)), done: 1 };
const STEPS = (): [Step, Step, Step, Step, Step] => [
  { signature: "s1", units: 4, tokens: 0, pos: 1, done: 0, lines: [] },
  { signature: "s2", units: 5, tokens: 1, pos: 3, done: 0, lines: [" a"] },
  { signature: "s3", units: 4, tokens: 1, pos: 4, done: 0, lines: [" b"] },
  { signature: "s4", units: 2, tokens: 1, pos: 5, done: 1, lines: ["."] },
  { signature: "s5", units: 0, tokens: 0, pos: 5, done: 1, lines: [] },
];

test("Steps that agree with the run are the same, wherever the end is noticed", () => {
  assert.deepStrictEqual(compareSteps(STEPS(), RUN), { differ: [], units: 15, pieces: 3, pos: 5, ended: 1 });
  // The Step that ran the last unit had no room to notice the end; the next one did.
  const late = STEPS();
  late[3].done = 0;
  assert.deepStrictEqual(compareSteps(late, RUN).differ, []);
  // A story that isn't finished: the run stops where the chain is.
  const part = { trace: RUN.trace.slice(0, 9), pieces: RUN.pieces.slice(0, 1), done: 0 };
  assert.deepStrictEqual(compareSteps(STEPS().slice(0, 2), part), { differ: [], units: 9, pieces: 1, pos: 3, ended: 0 });
  assert.deepStrictEqual(compareSteps([], { trace: "", pieces: [], done: 0 }), { differ: [], units: 0, pieces: 0, pos: 0, ended: 0 });
});

test("a Step that differs is found, with what differs", () => {
  const why = (change: (steps: [Step, Step, Step, Step, Step]) => void) => {
    const steps = STEPS();
    change(steps);
    return compareSteps(steps, RUN).differ.map((d) => [d.signature, d.why.join(" | ")] as const);
  };
  const saidFirst = (change: (steps: [Step, Step, Step, Step, Step]) => void) => found(why(change)[0])[1];
  // Another word piece, in the Step that logged it and nowhere else.
  let d = why((s) => (s[2].lines = [" c"]));
  assert.strictEqual(d.length, 1);
  assert.strictEqual(d[0]?.[0], "s3");
  assert.match(found(d[0])[1], /logged \[" c"\], and this machine writes \[" b"\]/);
  // A word piece too many, a position off, more units than there are.
  assert.match(saidFirst((s) => (s[1].tokens = 2)), /wrote 2 word pieces, and this machine writes 1/);
  assert.match(saidFirst((s) => (s[0].pos = 2)), /position 2, and this machine is at 1/);
  d = why((s) => (s[4].units = 3));
  assert.deepStrictEqual(d.map((x) => x[0]), ["s5"]);
  assert.match(found(d[0])[1], /ran 3 units, and this machine had 0 left/);
  // The end: said too early, for another reason, or taken back.
  assert.match(saidFirst((s) => (s[2].done = 1)), /story is over, and this machine still has units to run/);
  d = why((s) => (s[3].done = s[4].done = 2));
  assert.deepStrictEqual(d.map((x) => x[0]), ["s4", "s5"]);
  assert.match(found(d[0])[1], /ended because the session was full, and here the model ended the story/);
  assert.match(saidFirst((s) => (s[4].done = 0)), /running, after an earlier Step said it was over/);
  // A unit too many early on shows where the story runs out.
  d = why((s) => (s[0].units = 5));
  assert.deepStrictEqual(d.map((x) => x[0]), ["s4"]);
  assert.match(found(d[0])[1], /ran 2 units, and this machine had 1 left/);
});

/** A model account: the program's 96-byte header, then the model's bytes. */
function modelAccount(blob: Buffer, change: AccountChange = {}): Account {
  const h = Buffer.alloc(96);
  h.write("NMDL", 0, "latin1");
  h.writeUInt32LE(change.state ?? 1, 4);
  h.writeUInt32LE(change.len ?? blob.length, 8);
  h.writeUInt32LE(change.parts ?? 0, 12);
  address(WALLET).copy(h, 16);
  (change.hash || crypto.createHash("sha256").update(blob).digest()).copy(h, 48);
  return { owner: change.owner || PROGRAM, lamports: 1, data: Buffer.concat([h, blob]) };
}

test("a model account is read with its fingerprint, and anything wrong with it is said", () => {
  const blob = crypto.randomBytes(500);
  const good = readModel(modelAccount(blob), PROGRAM);
  assert.deepStrictEqual(good.wrong, []);
  assert.deepStrictEqual(good.blob, blob);
  assert.strictEqual(good.stored, crypto.createHash("sha256").update(blob).digest("hex"));
  // One part, written the way accounts made after parts existed are.
  assert.deepStrictEqual(readModel(modelAccount(blob, { parts: 1 }), PROGRAM).wrong, []);

  const said = (change: AccountChange, re: RegExp) => assert.match(readModel(modelAccount(blob, change), PROGRAM).wrong.join(" | "), re);
  said({ state: 0 }, /isn't locked/);
  said({ owner: addr("someone") }, /belongs to .*, not to the program/);
  said({ hash: Buffer.alloc(32, 9) }, /hash to .* fingerprint stored with it is 0909/);
  said({ len: 499 }, /header says 499 bytes and the account holds 500/);
  const changed = modelAccount(blob);
  flipBits(changed.data, 300, 1);
  assert.match(readModel(changed, PROGRAM).wrong.join(), /fingerprint stored/);

  assert.match(readModel(null, PROGRAM).wrong.join(), /doesn't exist/);
  assert.match(readModel({ owner: PROGRAM, data: Buffer.alloc(200) }, PROGRAM).wrong.join(), /doesn't hold a model/);
  assert.strictEqual(readModel({ owner: PROGRAM, data: Buffer.alloc(10) }, PROGRAM).blob, undefined);
  assert.throws(() => readModel(modelAccount(blob, { parts: 3 }), PROGRAM), CantReplay);
});

test("a session account is the session made here, in today's cache order or the first story's", () => {
  const layout = { x: 96, tokens: 352, kv: 608, len: 2000 };
  const session = crypto.randomBytes(2000);
  const byKind = Buffer.concat([session.subarray(0, 700), session.subarray(1300), session.subarray(700, 1300)]);
  const run = { session, byKind, layout };
  const acct = (body: Buffer) => ({ data: Buffer.concat([address(WALLET), body]) });
  assert.deepStrictEqual(compareSession(acct(session), run), { same: true, order: "layer" });
  assert.deepStrictEqual(compareSession(acct(byKind), run), { same: true, order: "kind" });

  const flip = (at: number) => {
    const b = Buffer.from(session);
    flipBits(b, at, 0x55);
    return compareSession(acct(b), run);
  };
  assert.match(found(flip(24).why), /^1 of 2,000 bytes differ, the first at byte 24, in its header$/);
  assert.match(found(flip(100).why), /in the numbers carried between layers$/);
  assert.match(found(flip(360).why), /in its word pieces$/);
  assert.match(found(flip(1999).why), /first at byte 1,999, in its cache of keys and values$/);
  assert.strictEqual(flip(5).same, false);
  assert.match(found(compareSession(acct(session.subarray(0, 1500)), run).why), /holds 1,500 bytes .* is 2,000/);
});

/** A `fetch` that answers from a list: a status, an error to throw, or a JSON-RPC body. */
function answers(list: RpcReply[]): { f: Fetcher; seen: unknown[] } {
  const seen: unknown[] = [];
  const f: Fetcher = async (_url, init) => {
    seen.push(JSON.parse(init.body));
    const a = list.shift();
    if (a instanceof Error) throw a;
    if (typeof a === "number") return { status: a, ok: false, headers: { get: (h: string) => (h === "retry-after" && a === 429 ? "10" : null) }, json: async () => ({}) };
    return { status: 200, ok: true, headers: { get: () => null }, json: async () => a };
  };
  return { f, seen };
}

test("a request the endpoint turns away is sent again, and one it refuses is not", async () => {
  const waits: number[] = [];
  const wait = async (ms: number) => void waits.push(ms);
  let a = answers([429, new TypeError("fetch failed"), 503, { error: { code: -32005, message: "Node is behind" } }, { result: 42 }]);
  let rpc = new Rpc("http://rpc", { rate: 0, fetch: a.f, wait });
  assert.strictEqual(await rpc.call("getSlot", [1]), 42);
  assert.strictEqual(a.seen.length, 5);
  assert.deepStrictEqual(a.seen[0], { jsonrpc: "2.0", id: 1, method: "getSlot", params: [1] });
  // The endpoint's own wait after a 429, then longer each time.
  assert.deepStrictEqual(waits, [10_000, 1000, 2000, 4000]);

  a = answers([{ error: { code: -32602, message: "Invalid param" } }, { result: 1 }]);
  rpc = new Rpc("http://rpc", { rate: 0, fetch: a.f, wait });
  await assert.rejects(rpc.call("getSlot", []), (e) => e instanceof CantReplay && /getSlot: Invalid param/.test(e.message));
  assert.strictEqual(a.seen.length, 1);

  a = answers([404]);
  await assert.rejects(new Rpc("http://rpc", { rate: 0, fetch: a.f, wait }).call("getSlot", []), /HTTP 404/);

  a = answers([429, 429, 429, 429]);
  rpc = new Rpc("http://rpc", { rate: 0, tries: 3, fetch: a.f, wait });
  await assert.rejects(rpc.call("getTransaction", []), (e) => e instanceof CantReplay && /getTransaction: HTTP 429, 3 times.*--rate.*--url/.test(e.message));
  assert.strictEqual(a.seen.length, 3);
});

test("a message never repeats an RPC's URL, which may hold a key", async () => {
  const url = "https://rpc.example.com/?api-key=SECRET123";
  const wait = async () => {};
  const refused = Object.assign(new TypeError(`fetch failed for ${url}`), { cause: { code: "ECONNREFUSED" } });
  let e = await thrownBy(new Rpc(url, { rate: 0, tries: 2, fetch: answers([refused, refused]).f, wait }).call("getSlot", []));
  assert.match(e.message, /getSlot: the connection failed \(ECONNREFUSED\), 2 times\. The RPC at rpc\.example\.com may be limiting/);
  assert.doesNotMatch(e.message, /SECRET123|api-key/);
  e = await thrownBy(new Rpc(url, { rate: 0, tries: 1, fetch: answers([429]).f, wait }).call("getSlot", []));
  assert.doesNotMatch(e.message, /SECRET123/);
  e = await thrownBy(cluster({ host: "rpc.example.com", url, call: async () => null }).transaction("sig"));
  assert.match(e.message, /RPC at rpc\.example\.com doesn't have transaction sig/);
  assert.doesNotMatch(e.message, /SECRET123/);
  assert.throws(() => new Rpc("not a url"), CantReplay);
});

test("requests go out no faster than the rate", async () => {
  const waits: number[] = [];
  const a = answers([{ result: 1 }, { result: 2 }, { result: 3 }]);
  const rpc = new Rpc("http://rpc", { rate: 2, fetch: a.f, wait: async (ms: number) => void waits.push(ms) });
  for (const want of [1, 2, 3]) assert.strictEqual(await rpc.call("getSlot", []), want);
  // The first goes at once; each later one waits out what is left of half a second.
  assert.strictEqual(waits.length, 2);
  assert.ok(waits.every((ms) => ms > 400 && ms <= 1000), `waited ${waits}`);
  assert.strictEqual(rpc.sent, 3);
});

test("a cluster's answers become transactions, oldest first", async () => {
  const page = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ signature: `s${from - i}` }));
  const calls: [method: string, params: [string, { before?: string }]][] = [];
  const data = startData({ prompt: [1, 2] });
  const rpc = {
    url: "http://rpc",
    host: "rpc",
    call: async (method: string, params: [string, { before?: string }]) => {
      calls.push([method, params]);
      if (method === "getSignaturesForAddress") return params[1].before === undefined ? page(1200, 1000) : params[1].before === "s201" ? page(200, 200) : assert.fail("wrong page");
      if (method === "getAccountInfo") return params[0] === MODEL ? { value: { owner: PROGRAM, lamports: 5, data: [Buffer.from("hello").toString("base64"), "base64"] } } : { value: null };
      if (params[0] === "gone") return null;
      return {
        slot: 77,
        blockTime: 1_700_000_000,
        meta: { err: params[0] === "bad" ? { InstructionError: [0, "Custom"] } : null, fee: 5000, computeUnitsConsumed: 123, logMessages: ["a", "b"], loadedAddresses: { writable: [SESSION], readonly: [MODEL] } },
        transaction: { message: { accountKeys: [WALLET, PROGRAM], instructions: [{ programIdIndex: 1, accounts: [2, 3, 0], data: b58(data) }] } },
      };
    },
  };
  const c = cluster(rpc);
  const sigs = await c.signatures(SESSION);
  assert.strictEqual(sigs.length, 1200);
  assert.deepStrictEqual([sigs[0], sigs[1199]], ["s1", "s1200"]);
  assert.deepStrictEqual(calls.map((x) => x[1][1].before), [undefined, "s201"]);

  const t = await c.transaction("ok");
  assert.deepStrictEqual({ ...t, instructions: undefined }, { signature: "ok", slot: 77, time: 1_700_000_000, failed: false, fee: 5000, compute: 123, logs: ["a", "b"], instructions: undefined });
  // Addresses from a lookup table follow the transaction's own.
  assert.deepStrictEqual(t.instructions, [{ program: PROGRAM, accounts: [SESSION, MODEL, WALLET], data }]);
  assert.strictEqual((await c.transaction("bad")).failed, true);
  await assert.rejects(c.transaction("gone"), (e) => e instanceof CantReplay && /doesn't have transaction gone/.test(e.message));

  assert.deepStrictEqual(await c.account(MODEL), { owner: PROGRAM, lamports: 5, data: Buffer.from("hello") });
  assert.strictEqual(await c.account(SESSION), null);
});

// ---- the whole check, on a chain made up from a real run -------------------------------

const BLOB = path.join(import.meta.dirname, "../weights/stories260K.nllm");
const real = fs.existsSync(CLI) && fs.existsSync(BLOB);
const skip = real ? false : "needs packages/model/target/release/neuron-llm (npm run model:replay builds it) and packages/model/weights/stories260K.nllm (npm run model:fetch, then npm run model -- convert)";

/**
 * A chain that holds one story: the transactions a client would have sent for it, cut the
 * way Steps cut a story, and the two accounts as the program would have left them.
 */
function madeUp(t: TestContext, { start = {}, cut = [4, 4, 3, 3, 2], stopAfter = null, order = "session", idle = 2 }: StoryGiven = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "replay-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const blob = fs.readFileSync(BLOB);
  const begin = parseStart(startData({ maxSeq: 24, ...start }));
  const run = runHere({ dir, blob, model: MODEL, start: begin, units: stopAfter });
  const txs = [startTx({ maxSeq: 24, ...start })];
  let unit = 0;
  let piece = 0;
  let pos = 0;
  for (let i = 0; unit < run.trace.length; i++) {
    const ran = run.trace.slice(unit, unit + found(cut[i % cut.length]));
    const picked = [...ran].filter((c) => c === "T").length;
    unit += ran.length;
    pos += [...ran].filter((c) => c !== "L").length;
    const done = unit === run.trace.length ? run.done : 0;
    txs.push(stepTx({ units: ran.length, tokens: picked, pos, done, lines: run.pieces.slice(piece, piece + picked).flatMap(linesFor) }));
    piece += picked;
  }
  // Steps that were still on their way when the story ended.
  if (run.done) for (let i = 0; i < idle; i++) txs.push(stepTx({ units: 0, pos, done: run.done }));
  const accounts: Record<string, Account> = { [MODEL]: modelAccount(blob), [SESSION]: { owner: PROGRAM, lamports: 1, data: Buffer.concat([address(WALLET), run[order]]) } };
  const read: string[] = [];
  const source: Source = {
    signatures: async () => txs.map((x) => x.signature),
    transaction: async (sig) => (read.push(sig), found(txs.find((x) => x.signature === sig))),
    account: async (a) => accounts[a] || null,
  };
  const said: string[] = [];
  const go = (more: { quick?: boolean } = {}) => check({ source, session: SESSION, dir, say: (l) => said.push(l), ...more });
  return { run, txs, accounts, read, said, go, dir };
}

test("a story on a chain is replayed: every Step, every word piece, every byte", { skip }, async (t) => {
  const c = madeUp(t);
  const r = await c.go();
  assert.deepStrictEqual(r.wrong, []);
  assert.strictEqual(r.same, true);
  const f = r.facts;
  assert.strictEqual(f.transactions, c.txs.length);
  assert.deepStrictEqual([f.program, f.model, f.failed, f.idle], [PROGRAM, MODEL, 0, 2]);
  assert.strictEqual(f.steps, c.txs.length - 1);
  assert.deepStrictEqual([f.units, f.unitsOnChain, f.pieces, f.piecesOnChain], [c.run.trace.length, c.run.trace.length, c.run.pieces.length, c.run.pieces.length]);
  assert.strictEqual(f.fees, 10000 + 5000 * (c.txs.length - 1));
  assert.strictEqual(f.cacheOrder, "layer");
  assert.strictEqual(f.fingerprint, crypto.createHash("sha256").update(fs.readFileSync(BLOB)).digest("hex"));
  // 24 positions of 5 layers, an end for each position but the last, 4 of them the prompt's.
  assert.strictEqual(c.run.trace.length, 24 * 5 + 23);
  assert.strictEqual(c.run.pieces.length, 19);
  assert.ok(f.text?.startsWith("Once upon a time"), f.text);
  const text = c.said.join("\n");
  assert.match(text, /same {7}the model: its bytes hash/);
  assert.match(text, /same {7}the session account: all 13,840 bytes/);
  assert.match(text, new RegExp(`same {7}every Step: ${f.steps} of ${f.steps} `));
  assert.match(text, /same {7}the whole story: 19 of 19 word pieces, 143 of 143 units/);
  assert.doesNotMatch(text, /DIFFERENT/);
  // Every transaction was read once, the oldest first.
  assert.deepStrictEqual(c.read, c.txs.map((x) => x.signature));
});

test("the first story's cache order is recognised, and --quick reads one transaction", { skip }, async (t) => {
  const c = madeUp(t, { order: "byKind" });
  const r = await c.go({ quick: true });
  assert.strictEqual(r.same, true);
  assert.strictEqual(r.facts.cacheOrder, "kind");
  assert.strictEqual(r.facts.steps, undefined);
  assert.deepStrictEqual(c.read, [c.txs[0]?.signature]);
  assert.match(c.said.join("\n"), /cache is in the order the program used when it wrote its first story/);
  assert.match(c.said.join("\n"), /--quick: the other \d+ transactions weren't read/);
});

test("a changed word piece, a changed byte and a changed model are each found", { skip }, async (t) => {
  // A Step's log says another word.
  let c = madeUp(t);
  const step = found(c.txs.find((x) => x.logs.some((l) => l.startsWith("Program log:  "))));
  step.logs = step.logs.map((l) => (l.startsWith("Program log:  ") ? "Program log:  dragon" : l));
  let r = await c.go();
  assert.strictEqual(r.same, false);
  assert.strictEqual(r.wrong.length, 1);
  assert.match(found(r.wrong[0]), new RegExp(`^1 of \\d+ Steps differ, the first in transaction ${step.signature}: it logged \\[" dragon"\\]`));
  assert.match(c.said.join("\n"), /DIFFERENT {2}every Step/);
  assert.match(c.said.join("\n"), /same {7}the session account/);

  // One byte of the session account's cache.
  c = madeUp(t);
  flipBits(found(c.accounts[SESSION]).data, 32 + c.run.layout.kv + 10, 1);
  r = await c.go();
  assert.strictEqual(r.same, false);
  assert.match(r.wrong.join(), /session account differs: 1 of [\d,]+ bytes differ, .* in its cache of keys and values/);
  assert.match(c.said.join("\n"), /same {7}every Step/);

  // One byte of the model: the fingerprint no longer fits, and the run from those bytes may differ too.
  c = madeUp(t);
  flipBits(found(c.accounts[MODEL]).data, 96 + 70_000, 0x40);
  r = await c.go();
  assert.strictEqual(r.same, false);
  assert.match(found(r.wrong[0]), /model's bytes hash to .* fingerprint stored with it/);
  assert.match(c.said.join("\n"), /DIFFERENT {2}the model/);

  // The session account under another wallet's name.
  c = madeUp(t);
  address(addr("thief")).copy(found(c.accounts[SESSION]).data, 0);
  r = await c.go();
  assert.deepStrictEqual(r.wrong, ["the session account's owner isn't the wallet that signed StartSession"]);
});

test("transactions missing from an RPC's history show as a story that isn't all there", { skip }, async (t) => {
  const c = madeUp(t);
  c.txs.splice(5, c.txs.length - 5);
  const r = await c.go();
  assert.strictEqual(r.same, false);
  assert.match(r.wrong.join(" | "), /session account says the story is over, and the last Step the RPC returned says it isn't/);
  assert.match(r.wrong.join(" | "), /account for \d+ of the 143 units this story takes/);
});

test("a story that isn't finished, one that was closed, and one started again", { skip }, async (t) => {
  // Not finished: the run stops where the chain is, and the bytes are compared there.
  let c = madeUp(t, { stopAfter: 50 });
  let r = await c.go();
  assert.deepStrictEqual(r.wrong, []);
  assert.deepStrictEqual([r.facts.units, r.facts.unitsOnChain], [50, 50]);
  assert.match(c.said.join("\n"), /stopped where the chain is, since the story isn't finished/);
  assert.match(c.said.join("\n"), /same {7}the session account/);
  await assert.rejects(madeUp(t, { stopAfter: 50 }).go({ quick: true }), /--quick compares the accounts alone/);

  // Closed: no bytes left, the Steps are still compared.
  c = madeUp(t);
  delete c.accounts[SESSION];
  c.txs.push(tx([{ program: PROGRAM, accounts: [SESSION, WALLET, WALLET], data: Buffer.from([6]) }], [`Program ${PROGRAM} invoke [1]`, `Program ${PROGRAM} success`]));
  r = await c.go();
  assert.deepStrictEqual(r.wrong, []);
  assert.strictEqual(r.facts.sessionBytes, undefined);
  assert.match(c.said.join("\n"), /session account has been closed/);
  assert.match(c.said.join("\n"), /same {7}the whole story/);

  // Started again with another prompt: the account and the Steps are the second story's.
  const first = madeUp(t, { start: { prompt: [1, 403] } });
  c = madeUp(t);
  c.txs.unshift(...first.txs.slice(0, 6));
  r = await c.go();
  assert.deepStrictEqual(r.wrong, []);
  assert.strictEqual(r.facts.steps, c.txs.length - 7);
  assert.match(c.said.join("\n"), /the session was started 2 times: this is its last story, and what was compared above was its first/);
  assert.ok(r.facts.text?.startsWith("Once upon a time"));
});

test("an address that isn't a story's is turned away after one transaction", async () => {
  const read: string[] = [];
  const source = (txs: Tx[]): Source => ({
    signatures: async () => txs.map((x) => x.signature),
    transaction: async (sig) => (read.push(sig), found(txs.find((x) => x.signature === sig))),
    account: async () => null,
  });
  // A model's address: its first transaction is an upload, and no later one is asked for.
  const upload = () => tx([{ program: PROGRAM, accounts: [SESSION, WALLET], data: Buffer.from([0, 1, 0, 0, 0]) }], [`Program ${PROGRAM} invoke [1]`, `Program ${PROGRAM} success`]);
  const txs = [upload(), upload(), upload()];
  await assert.rejects(check({ source: source(txs), session: SESSION, dir: os.tmpdir() }), (e) => e instanceof CantReplay && /is InitModel, and it replays/.test(e.message));
  assert.deepStrictEqual(read, [txs[0]?.signature]);
  // No transactions at all, and something that isn't an address.
  await assert.rejects(check({ source: source([]), session: SESSION, dir: os.tmpdir() }), /no transactions name/);
  await assert.rejects(check({ source: source(txs), session: "not-an-address", dir: os.tmpdir() }), CantReplay);
  // An account made in one transaction and started in the next is still a story: every
  // transaction is read before it gives up.
  read.length = 0;
  const made = tx([{ program: SYSTEM, accounts: [WALLET, SESSION], data: Buffer.from([0, 0, 0, 0]) }], [`Program ${SYSTEM} invoke [1]`, `Program ${SYSTEM} success`]);
  const transfer = () => tx([{ program: SYSTEM, accounts: [WALLET, SESSION], data: Buffer.from([2, 0, 0, 0]) }], [`Program ${SYSTEM} invoke [1]`, `Program ${SYSTEM} success`]);
  const none = [made, transfer(), transfer()];
  await assert.rejects(check({ source: source(none), session: SESSION, dir: os.tmpdir() }), /no StartSession for .* among 3 transactions/);
  assert.strictEqual(read.length, 3);
});

test("a story drawn with a seed replays, and another seed doesn't", { skip }, async (t) => {
  const start = { temp: 52429, minP: 6554, seed: 99n };
  const c = madeUp(t, { start });
  assert.deepStrictEqual((await c.go()).wrong, []);
  const greedy = madeUp(t);
  assert.notDeepStrictEqual(c.run.tokens, greedy.run.tokens);
  // The same Steps under a StartSession that names another seed.
  c.txs[0] = startTx({ maxSeq: 24, ...start, seed: 100n });
  const r = await c.go();
  assert.strictEqual(r.same, false);
  assert.match(r.wrong.join(" | "), /session account differs/);
});
