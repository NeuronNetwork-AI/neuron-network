import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { eachEntry } from "../../../append-log/index.ts";
import { verifySignature } from "../../../signatures/index.ts";
import type { OpenReports } from "../open-reports.ts";
import { at, keeping, machine, takes } from "./a-chain.ts";

const textOf = (file: string): string => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
const linesOf = (file: string): Record<string, string>[] => textOf(file).split("\n").filter(Boolean).map((line) => JSON.parse(line));
const isPublic = (reports: OpenReports) => ({ log: textOf(reports.file()), list: reports.list(), info: reports.info() });

test("a report taken today changes nothing in the public log, the list or the counts until the day is over", async (t) => {
  const { reports, until } = await keeping(t);
  const known = machine();
  await takes(reports, known.daily("2026-12-28"));
  await until("2026-12-29T00:10");
  const before = isPublic(reports);

  await takes(reports, known.daily("2026-12-29"));
  await until("2026-12-29T23:59");
  const sameDay = isPublic(reports);
  await until("2026-12-30T00:00");

  assert.deepEqual(sameDay, before);
  assert.deepEqual(before.list.map(({ key, last, reports: count }) => [key, last, count]), [[known.key, "2026-12-28", 1]]);
  assert.deepEqual(reports.list().map(({ key, last, reports: count }) => [key, last, count]), [[known.key, "2026-12-29", 2]]);
});

test("the public log doesn't show who reported before whom", async (t) => {
  const machines = [machine(), machine(), machine(), machine()].sort((a, b) => b.key.localeCompare(a.key));
  const { reports, until } = await keeping(t);
  await takes(reports, ...machines.map((m) => m.daily("2026-12-28")));

  await until("2026-12-29T00:00");

  assert.deepEqual(linesOf(reports.file()).map(({ key }) => key), machines.map(({ key }) => key).reverse());
});

test("nothing public holds a time finer than a day", async (t) => {
  const { reports, clock, until } = await keeping(t, { clock: at("2026-12-28T09:37") });
  await takes(reports, machine().daily("2026-12-28"), machine().old(clock.t), machine().differing("2026-12-28", 3900));
  await until("2026-12-29T00:00");

  const shown = textOf(reports.file()) + JSON.stringify([reports.list(), reports.pending()]);

  assert.equal(linesOf(reports.file()).length, 3);
  assert.doesNotMatch(shown, /T\d\d:|\\"at\\":|\b17\d{8}(?:\d{3})?\b/);
  assert.deepEqual([...new Set(shown.match(/\d{4}-\d\d-\d\d/g))].sort(), ["2026-12-07", "2026-12-11", "2026-12-28"]);
});

test("a block that differs is public at once", async (t) => {
  const { reports } = await keeping(t);
  const odd = machine();

  await takes(reports, odd.differing("2026-12-28", 3900));

  assert.deepEqual(linesOf(reports.file()).map(({ key, at: day }) => [key, day]), [[odd.key, "2026-12-28"]]);
});

test("a block that differs shows in the list at once, and counts once however often it is sent", async (t) => {
  const { reports, until } = await keeping(t);
  const odd = machine();
  await takes(reports, odd.daily("2026-12-28"));
  await until("2026-12-29T09:00");
  assert.deepEqual(reports.list().map(({ disagrees }) => disagrees), [null]);
  const sent = odd.differing("2026-12-29", 4050);

  await takes(reports, sent, sent);

  assert.deepEqual(reports.list().map(({ disagrees, disagreed }) => [disagrees, disagreed]), [[4050, 1]]);
});

test("someone else can't send a machine's public report again under another spelling of its signature", async (t) => {
  const { reports } = await keeping(t);
  const sent = machine().differing("2026-12-28", 3900);
  await takes(reports, sent);
  const once = textOf(reports.file());

  for (const signature of [`${sent.signature} `, sent.signature.replace(/==$/, ""), ` ${sent.signature}`]) {
    await assert.rejects(reports.take({ message: sent.message, signature }, "8.8.8.8"), { code: "signature" });
  }

  assert.equal(textOf(reports.file()), once);
});

test("a report is kept for thirty days and then gone from the log and the list", async (t) => {
  const { reports, until, byDay, today } = await keeping(t);
  await takes(reports, machine().daily("2026-12-28"));

  await until("2027-01-27T12:00");
  const onTheThirtieth = [linesOf(reports.file()).length, reports.list().length];
  await until("2027-01-28T00:00");

  assert.deepEqual([onTheThirtieth, reports.list(), linesOf(reports.file())], [[1, 1], [], []]);
  assert.deepEqual([textOf(byDay), textOf(today)], ["", ""]);
});

test("when a day's reports are deleted, those of the day after stay", async (t) => {
  const { reports, until } = await keeping(t);
  const who = machine();
  await takes(reports, who.daily("2026-12-28"));
  await until("2026-12-29T09:00");
  await takes(reports, who.daily("2026-12-29"));

  await until("2027-01-28T00:00");

  assert.deepEqual(linesOf(reports.file()).map(({ at: day }) => day), ["2026-12-29"]);
  assert.equal(reports.list()[0]?.reports, 1);
});

test("every line of the public log checks by itself, and the list follows from the public log", async (t) => {
  const { reports, clock, until, file } = await keeping(t);
  const [a, b] = [machine(), machine()];
  await takes(reports, a.daily("2026-12-28"), b.daily("2026-12-28"));
  await until("2026-12-29T08:00");
  await takes(reports, a.daily("2026-12-29"), b.differing("2026-12-29", 3700));
  await until("2026-12-30T08:00");
  const list = reports.list();

  const copy = await keeping(t, { clock, file: `${file}.copy.jsonl` });
  fs.copyFileSync(reports.file(), copy.byDay);
  const fromTheLog = await copy.reopened();

  let checked = 0;
  eachEntry<{ message: string; signature: string; key: string }>(reports.file(), ({ message, signature, key }) => {
    assert.ok(verifySignature(message, signature, key));
    checked += 1;
  });
  assert.equal(checked, 4);
  assert.deepEqual([list.length, fromTheLog.list()], [2, list]);
});

test("a restart in the middle of the day loses no report and shows none early", async (t) => {
  const { reports, until, reopened } = await keeping(t);
  const known = machine();
  await takes(reports, known.daily("2026-12-28"));

  const after = await reopened();
  assert.deepEqual([after.list(), after.pending().map(({ key }) => key)], [[], [known.key]]);
  await until("2026-12-29T00:00");

  assert.deepEqual(after.list().map(({ key }) => key), [known.key]);
});

test("a day that can't be closed is tried again, and until then the list and the log stay as they were", async (t) => {
  const { reports, until, clock, byDay, today, said } = await keeping(t);
  const known = machine();
  await takes(reports, known.daily("2026-12-28"));
  await until("2026-12-29T09:00");
  await takes(reports, known.daily("2026-12-29"));
  const before = isPublic(reports);
  for (const file of [byDay, today]) fs.mkdirSync(`${file}.next`);

  await until("2027-01-28T00:00");
  const whileStuck = reports.list().map(({ last }) => last);
  const triedAtOnce = said.length;
  clock.t += 59_999;
  reports.list();
  await assert.rejects(reports.take({ message: "", signature: "" }, "8.8.8.8"), { code: "report" });
  for (const file of [byDay, today]) fs.rmdirSync(`${file}.next`);
  clock.t += 1;

  assert.equal(said.length, triedAtOnce);
  assert.deepEqual([before.list.map(({ last }) => last), whileStuck], [["2026-12-28"], ["2026-12-29"]]);
  assert.deepEqual(linesOf(reports.file()).map(({ at: day }) => day), ["2026-12-29"]);
  assert.equal(textOf(today), "");
  assert.match(said[0] ?? "", /^operators' reports: the day before couldn't be closed \(EISDIR/);
});

test("a server that stopped halfway through publishing a day publishes the rest once", async (t) => {
  const { reports, until, byDay, today, reopened } = await keeping(t);
  await takes(reports, machine().daily("2026-12-28"), machine().daily("2026-12-28"));
  const waiting = textOf(today);
  await until("2026-12-29T00:00");
  reports.list();
  const whole = textOf(byDay);
  fs.writeFileSync(byDay, `${whole.split("\n")[0]}\n`);
  fs.writeFileSync(today, waiting);

  await (await reopened()).list();

  assert.equal(textOf(byDay), whole);
  assert.equal(textOf(today), "");
});
