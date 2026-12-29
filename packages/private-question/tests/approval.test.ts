import test from "node:test";
import assert from "node:assert";
import { lockQuestion } from "../index.ts";
import type { Entry, Rules } from "../registry/index.ts";
import { approvedFor, asMachine, asRegistryEntry, whyNot } from "../registry/index.ts";
import { found } from "../../../tests/shared/found.ts";
import { aQuestion, makeMachines, refusedAs } from "./a-question.ts";
import { MODEL, NOW, RULES, nameOf } from "./a-registry.ts";

const anEntry = (changes: Partial<Entry> = {}): Entry => ({
  machine: nameOf(1),
  key: new Uint8Array(1_216),
  measurement: "cd".repeat(32),
  from: NOW - 100,
  until: NOW + 100,
  provider: 3,
  dataCenter: 700,
  hasEnded: false,
  models: [MODEL],
  ...changes,
});
const reasonFor = (changes: Partial<Entry>, rules: Rules = RULES, now = NOW) => whyNot(anEntry(changes), MODEL, rules, now);

test("an entry counts from the second it starts until the second it runs out", () => {
  assert.deepStrictEqual([-101, -100, 0, 99, 100].map((after) => reasonFor({}, RULES, NOW + after)), ["wrong-time", null, null, null, "wrong-time"]);
});

test("an entry that was ended, or whose software, place or model isn't approved, doesn't count", () => {
  assert.strictEqual(reasonFor({ hasEnded: true }), "ended");
  assert.strictEqual(reasonFor({ measurement: "ce".repeat(32) }), "software-not-approved");
  assert.strictEqual(reasonFor({ provider: 4 }), "place-not-approved");
  assert.strictEqual(reasonFor({ dataCenter: 701 }), "place-not-approved");
  assert.strictEqual(reasonFor({ models: ["ef".repeat(32)] }), "model-not-held");
  assert.strictEqual(reasonFor({}, { ...RULES, models: new Set() }), "model-not-approved");
});

test("the same entry serves an app whose rules approve its software, and not one whose rules don't", () => {
  const older: Rules = { ...RULES, measurements: new Set(["11".repeat(32)]) };

  assert.deepStrictEqual([approvedFor(MODEL, [anEntry()], RULES, NOW).length, approvedFor(MODEL, [anEntry()], older, NOW).length], [1, 0]);
});

test("a question is never locked for a machine that doesn't count", async () => {
  const machines = await makeMachines(9);
  const entries = machines.map(({ key }, at) => anEntry({ machine: nameOf(at), key, hasEnded: at === 0 }));
  const { locked } = await lockQuestion(aQuestion(), approvedFor(MODEL, entries, RULES, NOW).map(asMachine));

  assert.deepStrictEqual(locked.openings.map(({ machine }) => machine).sort(), entries.slice(1).map(({ machine }) => machine).sort());
  const oneMoreEnded = entries.map((entry, at) => ({ ...entry, hasEnded: at < 2 }));
  await assert.rejects(lockQuestion(aQuestion(), approvedFor(MODEL, oneMoreEnded, RULES, NOW).map(asMachine)), refusedAs("too-few-machines"));
});

test("a receipt is checked against the same entry", () => {
  assert.deepStrictEqual(asRegistryEntry(found([anEntry()][0])), { machine: nameOf(1), models: [MODEL], from: NOW - 100, until: NOW + 100 });
});
