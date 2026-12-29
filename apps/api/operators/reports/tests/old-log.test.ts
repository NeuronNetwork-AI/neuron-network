import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { dataDirWith } from "../../tests/fixtures/served.ts";
import { at, CHAIN, keeping, machine, takes } from "./a-chain.ts";
import type { Machine, Said } from "./a-chain.ts";

type Entry = { at: string; agrees: boolean | null; type: string; message: string; signature: string };
const arrived = (who: Machine, time: string, said: Said = {}, agrees: boolean | null = true): Entry => ({ type: "report", at: `${time}:07.123Z`, agrees, ...who.old(at(time).t, said) });
const fileWith = (dir: string, entries: Entry[]): string => {
  const file = path.join(dir, "operators.jsonl");
  fs.writeFileSync(file, entries.map((entry) => `${JSON.stringify(entry)}\n`).join(""));
  return file;
};
const linesOf = (file: string): Record<string, unknown>[] => fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));

test("the older log is turned into one line for each machine and day, without its times, blocks or signatures", async (t) => {
  const who = machine();
  const file = fileWith(dataDirWith(t), [arrived(who, "2026-12-26T12:00", { slot: 3672 }), arrived(who, "2026-12-27T12:00", { slot: 3816 }), arrived(who, "2026-12-27T21:40", { slot: 3870 }), arrived(who, "2026-12-28T02:20", { slot: 3898 })]);

  const { reports, byDay } = await keeping(t, { file });

  const lines = linesOf(byDay).map(({ id: _id, prev: _prev, ...line }) => line);
  const told = { type: "told", key: who.key, agrees: true, genesis: CHAIN, since: "2026-12-11", from: 1000, software: "neuron-node 0.1.0", disagrees: null };
  assert.deepEqual(lines, [{ ...told, at: "2026-12-27", slot: 3743 }]);
  assert.equal(reports.file(), byDay);
  assert.deepEqual(reports.list().map(({ key, first, last, reports: count }) => [key, first, last, count]), [[who.key, "2026-12-11", "2026-12-27", 1]]);
});

test("a difference in today's part of the older log is public at once, and a name put for the software is left out", async (t) => {
  const odd = { disagrees: { slot: 3900, details: [] }, software: "/Users/someone" };
  const file = fileWith(dataDirWith(t), [arrived(machine(), "2026-12-26T12:00", { slot: 3672 }), arrived(machine(), "2026-12-27T21:40", { slot: 3870 }), arrived(machine(), "2026-12-28T02:20", { slot: 3898, ...odd })]);

  const { byDay } = await keeping(t, { file });

  assert.deepEqual(linesOf(byDay).map(({ at: day, disagrees, software }) => [day, disagrees, software]), [["2026-12-27", null, "neuron-node 0.1.0"], ["2026-12-28", 3900, "neuron-node"]]);
});

test("a difference in the older log is still held against its machine, without its words", async (t) => {
  const [odd, other] = [machine(), machine()];
  const inWords = { slot: 3799, disagrees: { slot: 3700, details: ["/Users/someone"] } };
  const file = fileWith(dataDirWith(t), [arrived(other, "2026-12-26T12:00", { slot: 3672 }), arrived(odd, "2026-12-27T07:00", { slot: 3790 }), arrived(odd, "2026-12-27T09:12", inWords), arrived(other, "2026-12-27T09:20", { slot: 3799 })]);

  const { reports, byDay } = await keeping(t, { file });

  assert.deepEqual(reports.list().find(({ key }) => key === odd.key)?.verdict, { slot: 3700, kind: "odd", agree: 1 });
  assert.doesNotMatch(fs.readFileSync(byDay, "utf8"), /someone|details/);
});

test("older reports of another chain, from more than thirty days ago, or that nobody can read are left behind", async (t) => {
  const file = fileWith(dataDirWith(t), [
    arrived(machine(), "2026-12-27T09:12", { genesis: machine().key }),
    arrived(machine(), "2026-11-27T23:59", { slot: 1000 }),
    { ...arrived(machine(), "2026-12-27T09:12"), message: "hello" },
  ]);

  const { byDay } = await keeping(t, { file });

  assert.deepEqual(linesOf(byDay), []);
});

test("the older log is read once, and later starts keep what has come since", async (t) => {
  const who = machine();
  const file = fileWith(dataDirWith(t), [arrived(who, "2026-12-26T12:00", { slot: 3672 }), arrived(who, "2026-12-27T21:40", { slot: 3870 })]);
  const { reports, byDay, until, reopened } = await keeping(t, { file });
  await takes(reports, machine().daily("2026-12-28"));
  await until("2026-12-29T00:00");
  assert.equal(reports.list().length, 2);
  const since = fs.readFileSync(byDay, "utf8");

  await reopened();

  assert.equal(fs.readFileSync(byDay, "utf8"), since);
});

test("the older log is removed once nothing in it is from the last thirty days", async (t) => {
  const file = fileWith(dataDirWith(t), [arrived(machine(), "2026-12-27T21:40")]);
  fs.utimesSync(file, new Date("2026-12-27T21:40:00Z"), new Date("2026-12-27T21:40:00Z"));
  const { until } = await keeping(t, { file });
  await until("2027-01-26T12:00");
  const onTheThirtieth = fs.existsSync(file);

  await until("2027-01-27T00:05");

  assert.deepEqual([onTheThirtieth, fs.existsSync(file)], [true, false]);
});

test("an older log that can't be removed is said once a day, and reports are taken all the same", async (t) => {
  const file = path.join(dataDirWith(t), "operators.jsonl");
  const { reports, until, said } = await keeping(t, { file });
  fs.mkdirSync(file);
  fs.utimesSync(file, new Date("2026-11-01T00:00:00Z"), new Date("2026-11-01T00:00:00Z"));

  await until("2026-12-29T09:00");
  const [taken] = await takes(reports, machine().daily("2026-12-29"), machine().daily("2026-12-29"));

  assert.equal(taken?.ok, true);
  assert.deepEqual(said.map((line) => line.replace(/\(.*\)/, "(why)")), ["operators' reports: the older log couldn't be removed (why); trying again tomorrow"]);
});

test("what agreed in today's part of the older log waits for the day to end like any other report", async (t) => {
  const [who, again] = [machine(), machine()];
  const file = fileWith(dataDirWith(t), [arrived(who, "2026-12-26T12:00", { slot: 3672 }), arrived(who, "2026-12-27T21:40", { slot: 3870 }), arrived(again, "2026-12-28T02:20", { slot: 3898 }), arrived(who, "2026-12-28T02:20", { slot: 3898 })]);
  const { reports, clock, byDay, until } = await keeping(t, { file });
  await takes(reports, again.old(clock.t));
  const before = linesOf(byDay).map(({ at: day }) => day);

  await until("2026-12-29T00:00");

  assert.deepEqual(before, ["2026-12-27"]);
  assert.deepEqual(linesOf(reports.file()).slice(1).map(({ at: day, key }) => [day, key]), [who.key, again.key].sort((a, b) => a.localeCompare(b)).map((key) => ["2026-12-28", key]));
});

test("a start while the chain doesn't answer reads the older log all the same", async (t) => {
  const who = machine();
  const file = fileWith(dataDirWith(t), [arrived(who, "2026-12-26T12:00", { slot: 3672 }), arrived(who, "2026-12-27T21:40", { slot: 3870 })]);

  const { reports } = await keeping(t, { file, nodeUrl: "http://127.0.0.1:1" });

  assert.equal(reports.list().length, 1);
});

test("an older neuron-node's reports of one day become one line, about the end of the day before", async (t) => {
  const { reports, clock, until } = await keeping(t);
  const who = machine();
  await takes(reports, who.old(clock.t), who.old(clock.t, { slot: 3941 }), who.old(clock.t, { slot: 3942 }));

  await until("2026-12-29T00:00");

  assert.deepEqual(linesOf(reports.file()).map(({ type, at: day, slot }) => [type, day, slot]), [["told", "2026-12-28", 3887]]);
});

test("an older neuron-node that finds a difference is heard at once, without its words", async (t) => {
  const { reports, clock } = await keeping(t);

  await takes(reports, machine().old(clock.t, { slot: 3900, disagrees: { slot: 3901, details: ["/Users/someone"] } }));

  const said = fs.readFileSync(reports.file(), "utf8");
  assert.deepEqual(linesOf(reports.file()).map(({ type, disagrees }) => [type, disagrees]), [["told", 3901]]);
  assert.doesNotMatch(said, /someone|details|signature/);
});

test("an older neuron-node that is still catching up is answered as before, and nothing is kept", async (t) => {
  const { reports, clock, today } = await keeping(t, { clock: at("2026-12-28T00:20") });

  const [answer] = await takes(reports, machine().old(clock.t, { slot: 3886 }));

  assert.deepEqual([answer?.ok, answer?.agrees, fs.existsSync(today), reports.pending()], [true, true, false, []]);
});

test("the log the first version wrote is read, with its differences and none of its times", async (t) => {
  const written = fs.readFileSync(path.join(import.meta.dirname, "../../tests/fixtures/written-by-the-first-version.jsonl"), "utf8").replace('"at":"2026-12-11T12:08', '"at":"2026-12-10T12:08');
  const file = path.join(dataDirWith(t), "operators.jsonl");
  fs.writeFileSync(file, written);

  const { byDay } = await keeping(t, { file, clock: at("2026-12-12T09:00") });

  const moved = fs.readFileSync(byDay, "utf8");
  const told = linesOf(byDay).map(({ key, at: day, disagrees }) => [String(key).slice(0, 5), day, disagrees]);
  const matching = ["8SFqw", "9hSR6", "AKkzL", "AKnL4", "EdmxW", "GyGKx"].map((key) => [key, "2026-12-11", null]);
  assert.deepEqual(told.filter(([, , disagrees]) => disagrees === null).sort(), matching);
  assert.deepEqual(told.filter(([, , disagrees]) => disagrees !== null).sort(), [["AKnL4", "2026-12-11", 4500], ["GmaDr", "2026-12-11", 4984]]);
  assert.doesNotMatch(moved, /T\d\d:|signature|message/);
});

test("a difference on the older log's first day, whose midnight isn't known, doesn't show how far its machine was", async (t) => {
  const file = fileWith(dataDirWith(t), [arrived(machine(), "2026-12-27T09:12", { slot: 3799, disagrees: { slot: 3700, details: ["words"] } })]);

  const { byDay } = await keeping(t, { file });

  assert.deepEqual(linesOf(byDay).map(({ slot, from, disagrees }) => [slot, from, disagrees]), [[1000, 1000, 3700]]);
});
