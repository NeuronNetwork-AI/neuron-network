import test from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { Operators } from "../operators.ts";
import { parseReport, HEADING } from "../report.ts";

const CHAIN = "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B";
const BLOCKHASH = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
const ROOT = "ab".repeat(32);
const NOON = Date.parse("2026-12-11T12:00:00.000Z");
const NOON_SECS = 1796990400;

const BODY = { v: 1, genesis: CHAIN, key: "GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB", slot: 1200, blockhash: BLOCKHASH, stateRoot: ROOT, since: 1797000000, from: 1000, checked: 200, software: "neuron-node 0.1.0", at: NOON_SECS };
const messageOf = (changes: object): string => `${HEADING}\n${JSON.stringify({ ...BODY, ...changes })}`;
const readAs = (changes: object) => parseReport(messageOf(changes));
const picked = (answers: object) => ({ v: 3, answers: { mode: "picked", from: 1100, seen: 10, run: 1, ...answers } });

const BAD_COUNTS: [what: string, answers: object][] = [
  ["a negative number of answers seen", { seen: -1, run: -2 }],
  ["a negative number of answers run", { run: -1 }],
  ["part of an answer run", { run: 0.5 }],
  ["a number of answers in words", { seen: "10" }],
  ["more answers than can be counted exactly", { seen: 2 ** 53, run: 1 }],
  ["answers run again from a negative block", { from: -1 }],
];
for (const [what, answers] of BAD_COUNTS) {
  test(`a report with ${what} is no report`, () => {
    assert.ok(readAs(picked({})));

    assert.equal(readAs(picked(answers)), null);
  });
}

const paddedTo = (length: number) => messageOf({ note: "y".repeat(length - messageOf({ note: "" }).length) });

test("a report of exactly 4,096 characters is read", () => {
  const message = paddedTo(4096);

  assert.equal(message.length, 4096);
  assert.ok(parseReport(message));
});

test("a report of 4,097 characters is not", () => {
  assert.equal(parseReport(paddedTo(4097)), null);
});

test("a differing block may come with eight details and no more", () => {
  const withDetails = (n: number) => readAs({ disagrees: { slot: 1201, details: Array(n).fill("d") } });

  assert.ok(withDetails(8));
  assert.equal(withDetails(9), null);
});

function signed(changes: object = {}, keypair = Keypair.generate()) {
  const message = messageOf({ key: keypair.publicKey.toBase58(), ...changes });
  const signature = Buffer.from(ed25519.sign(Buffer.from(message), keypair.secretKey.slice(0, 32))).toString("base64");
  return { message, signature };
}

function atNoon(tip = 1200) {
  const clock = { t: NOON };
  const operators = new Operators({ chain: CHAIN, tip: async () => tip, block: async () => ({ blockhash: BLOCKHASH, stateRoot: ROOT }), now: () => clock.t });
  return { operators, clock };
}

test("a key may report again exactly four minutes after its last report", async () => {
  const { operators, clock } = atNoon();
  const keypair = Keypair.generate();
  operators.taken(await operators.take(signed({}, keypair)));

  clock.t += 4 * 60_000;
  const again = await operators.take(signed({ at: NOON_SECS + 240 }, keypair));

  assert.equal(again.agrees, true);
});

test("a key that reports one millisecond sooner is told to wait a second", async () => {
  const { operators, clock } = atNoon();
  const keypair = Keypair.generate();
  operators.taken(await operators.take(signed({}, keypair)));

  clock.t += 4 * 60_000 - 1;

  await assert.rejects(operators.take(signed({ at: NOON_SECS + 239 }, keypair)), { code: "soon", status: 429, retryIn: 1 });
});

test("a block five past our newest is taken, as one we can't compare", async () => {
  const { operators } = atNoon(1195);

  const entry = await operators.take(signed());

  assert.equal(entry.agrees, null);
});

test("a block six past our newest is refused", async () => {
  const { operators } = atNoon(1194);

  await assert.rejects(operators.take(signed()), { code: "ahead" });
});

test("a second report of a key while its first is being compared is turned down", async () => {
  let release = (_tip: number): void => {};
  const held = new Promise<number>((r) => (release = r));
  const operators = new Operators({ chain: CHAIN, tip: () => held, block: async () => null, now: () => NOON });
  const keypair = Keypair.generate();

  const first = operators.take(signed({}, keypair));

  await assert.rejects(operators.take(signed({ since: 1 }, keypair)), { code: "soon", retryIn: 5 });
  release(1200);
  assert.equal((await first).agrees, null);
});

test("a key can report again after the chain failed to answer for it", async () => {
  let down = true;
  const operators = new Operators({ chain: CHAIN, tip: async () => (down ? Promise.reject(new Error("no answer")) : 1200), block: async () => null, now: () => NOON });
  const keypair = Keypair.generate();
  await assert.rejects(operators.take(signed({}, keypair)), /no answer/);

  down = false;
  const entry = await operators.take(signed({}, keypair));

  assert.equal(entry.slot, 1200);
});

test("an operator stops counting as running thirty minutes after its last report", async () => {
  const { operators, clock } = atNoon();
  const keypair = Keypair.generate();
  for (const minutes of [0, 10, 20]) {
    clock.t = NOON + minutes * 60_000;
    operators.taken(await operators.take(signed({ at: NOON_SECS + minutes * 60 }, keypair)));
  }

  clock.t = NOON + 50 * 60_000 - 1;
  const justBefore = operators.info().active;
  clock.t += 1;

  assert.deepEqual([justBefore, operators.info().active], [1, 0]);
});
