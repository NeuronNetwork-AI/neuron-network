import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { Keypair } from "@solana/web3.js";
import { OperatorError } from "../refusals.ts";
import type { OperatorErrorCode } from "../refusals.ts";
import { at, CALLER, CHAIN, keeping, machine, takes } from "./a-chain.ts";
import type { Machine, Said } from "./a-chain.ts";

const TODAY = "2026-12-28";
const ANSWER_FAULT = { fault: { reason: "engine", model: CHAIN } };
const refusedAs = (code: OperatorErrorCode, status: number) => (e: unknown): boolean => e instanceof OperatorError && e.code === code && e.status === status;

test("a day's report is held for the day it is about, and its machine shows as joining", async (t) => {
  const { reports, today } = await keeping(t);
  const who = machine();
  const sent = who.daily(TODAY);

  const [answer] = await takes(reports, sent);

  const { prev, id, ...entry } = JSON.parse(fs.readFileSync(today, "utf8"));
  assert.deepEqual(answer, { ok: true, id, agrees: true, operators: 0, active: 0, reports: 0 });
  assert.deepEqual([entry, prev], [{ type: "report", at: TODAY, key: who.key, agrees: true, ...sent }, null]);
  assert.match(id, /^[A-Za-z0-9_-]{12}$/);
  assert.deepEqual(reports.pending(), [{ key: who.key, job: "checks", since: "2026-12-07" }]);
});

const REFUSED: [what: string, made: (who: Machine, now: number) => { message: string; signature: string }, code: OperatorErrorCode][] = [
  ["is for another chain", (who) => who.daily(TODAY, { genesis: who.key }), "chain"],
  ["is for yesterday", (who) => who.daily("2026-12-27"), "stale"],
  ["is for tomorrow", (who) => who.daily("2026-12-29", { slot: 3887 }), "stale"],
  ["another key signed", (who) => ({ ...who.daily(TODAY), signature: machine().daily(TODAY).signature }), "signature"],
  ["is past our newest block", (who) => who.daily(TODAY, { slot: 3943 }), "ahead"],
  ["is about a block in the middle of the day", (who) => who.daily(TODAY, { slot: 3900 }), "day"],
  ["is about an earlier day's end", (who) => who.daily(TODAY, { slot: 3743 }), "day"],
  ["can't check since the middle of a day", (who) => who.daily(TODAY, { slot: 3900, ...ANSWER_FAULT }), "day"],
  ["is an older one from eleven minutes ago", (who, now) => who.old(now - 11 * 60_000), "stale"],
  ["is an older one from three minutes ahead", (who, now) => who.old(now + 3 * 60_000), "stale"],
  ["is an older one that says why in words", (who, now) => who.old(now, { disagrees: { slot: 3901, details: ["/Users/someone"] } }), "old"],
  ["is an older one with a field of its own", (who, now) => who.old(now, { note: "/Users/someone" }), "report"],
];
for (const [what, made, code] of REFUSED) {
  test(`a report that ${what} is refused and not kept`, async (t) => {
    const { reports, clock, byDay, today } = await keeping(t);

    await assert.rejects(reports.take(made(machine(), clock.t), CALLER), refusedAs(code, 400));

    assert.deepEqual([fs.existsSync(byDay), fs.existsSync(today), reports.pending()], [false, false, []]);
  });
}

const TAKEN: [what: string, said: Said][] = [
  ["starts in the middle of the day, before it has run a block", { slot: 3900, from: 3900 }],
  ["can't check since the end of an earlier day", { slot: 3743, ...ANSWER_FAULT }],
  ["stopped before this server began to note where days end", { slot: 3500, ...ANSWER_FAULT }],
  ["can't check since the end of the day before", ANSWER_FAULT],
];
for (const [what, said] of TAKEN) {
  test(`a report of a machine that ${what} is taken`, async (t) => {
    const { reports } = await keeping(t, { since: "2026-12-27T00:05" });

    await takes(reports, machine().daily(TODAY, said));

    assert.equal(reports.pending().length, 1);
  });
}

test("around midnight a report is taken for the day that ended ten minutes ago and the one that begins in two", async (t) => {
  const { reports, clock, until } = await keeping(t, { clock: at("2026-12-29T00:10"), since: "2026-12-28T00:05" });
  clock.t -= 1;
  await takes(reports, machine().daily(TODAY));
  clock.t += 1;
  await assert.rejects(reports.take(machine().daily(TODAY), CALLER), refusedAs("stale", 400));

  await until("2026-12-29T23:58");
  await takes(reports, machine().daily("2026-12-30", { slot: 4100, from: 4100 }));
  clock.t -= 1;
  await assert.rejects(reports.take(machine().daily("2026-12-30", { slot: 4100, from: 4100 }), CALLER), refusedAs("stale", 400));
});

test("the same report twice, and another for the same day, are answered and kept once", async (t) => {
  const { reports, until, reopened } = await keeping(t);
  const who = machine();
  const sent = who.daily(TODAY);

  const [once, twice] = await takes(reports, sent, sent, who.daily(TODAY, { since: "2026-12-08" }));
  await takes(await reopened(), sent);
  await until("2026-12-29T00:00");

  assert.deepEqual(once, twice);
  assert.deepEqual((await reopened()).list().map(({ reports: count, first }) => [count, first]), [[1, "2026-12-07"]]);
});

test("a machine that said a block differs may still send its report for that day", async (t) => {
  const { reports, until } = await keeping(t);
  const who = machine();
  await takes(reports, who.differing(TODAY, 3900), who.daily(TODAY));

  await until("2026-12-29T00:00");

  assert.deepEqual(reports.list().map(({ reports: count, disagrees }) => [count, disagrees]), [[2, 3900]]);
});

test("a report whose block isn't ours is taken, says so, and is public at once", async (t) => {
  const { reports, byDay } = await keeping(t);

  const [answer] = await takes(reports, machine().daily(TODAY, { stateRoot: "11".repeat(32) }));

  assert.equal(answer?.agrees, false);
  assert.equal(JSON.parse(fs.readFileSync(byDay, "utf8")).agrees, false);
});

test("one place may bring five new machines a day, and the ones it brought keep reporting", async (t) => {
  const { reports, until } = await keeping(t);
  const brought = Array.from({ length: 5 }, () => machine());
  await takes(reports, ...brought.map((who) => who.daily(TODAY)));

  await assert.rejects(reports.take(machine().daily(TODAY), CALLER), refusedAs("rate", 429));

  await reports.take(machine().daily(TODAY), "8.8.8.8");
  await until("2026-12-29T09:00");
  await takes(reports, ...brought.map((who) => who.daily("2026-12-29")), machine().daily("2026-12-29"));
});

test("a full log takes no report, up to the byte", async (t) => {
  const { reports, today, reopened } = await keeping(t);
  await takes(reports, machine().daily(TODAY));
  const { size } = fs.statSync(today);

  await assert.rejects((await reopened({ maxBytes: size })).take(machine().daily(TODAY), CALLER), refusedAs("log", 503));
  assert.equal((await (await reopened({ maxBytes: size + 1 })).take(machine().daily(TODAY), CALLER)).ok, true);
});

test("a report that couldn't be saved is turned down and not counted", async (t) => {
  const { reports, today } = await keeping(t);
  fs.mkdirSync(today);

  await assert.rejects(reports.take(machine().daily(TODAY), CALLER), refusedAs("down", 503));

  assert.deepEqual(reports.pending(), []);
});

test("a node that doesn't answer turns a report down for now", async (t) => {
  const { reports, node } = await keeping(t);
  node.stop();

  await assert.rejects(reports.take(machine().daily(TODAY), CALLER), refusedAs("down", 503));
});

test("after a new chain starts, only reports for that chain are taken, and the list begins again", async (t) => {
  const { reports, until } = await keeping(t);
  await takes(reports, machine().daily(TODAY));
  await until("2026-12-29T09:00");
  assert.equal(reports.list().length, 1);
  const next = Keypair.generate().publicKey.toBase58();

  reports.reset(next);

  assert.deepEqual(reports.list(), []);
  await assert.rejects(reports.take(machine().daily("2026-12-29"), CALLER), refusedAs("chain", 400));
  await assert.rejects(reports.take(machine().daily("2026-12-29", { genesis: next }), CALLER), refusedAs("down", 503));
  await takes(reports, machine().daily("2026-12-29", { genesis: next, slot: 4080, from: 4080 }));
  await until("2026-12-30T09:00");
  await takes(reports, machine().daily("2026-12-30", { genesis: next }));
});

test("the server's status holds the counts and the public log's own record", async (t) => {
  const { reports, until } = await keeping(t);
  await takes(reports, machine().daily(TODAY));
  assert.deepEqual(reports.info(), { operators: 0, active: 0, reports: 0, record: { bytes: 0, head: null } });

  await until("2026-12-29T00:00");

  const { record, ...counts } = reports.info();
  assert.deepEqual([counts, record.bytes], [{ operators: 1, active: 1, reports: 1 }, fs.statSync(reports.file()).size]);
});
