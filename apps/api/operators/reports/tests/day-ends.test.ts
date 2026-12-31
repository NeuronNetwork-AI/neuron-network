import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { OperatorError } from "../refusals.ts";
import { at, CALLER, hashOf, keeping, machine, rootOf, takes } from "./a-chain.ts";

const isDown = (e: unknown): boolean => e instanceof OperatorError && e.code === "down" && e.status === 503;
const endsIn = (byDay: string): string => byDay.replace("-by-day.jsonl", "-day-ends.json");

test("a day's report is taken in the evening, long after the chain has dropped the block it is about", async (t) => {
  const { reports, until } = await keeping(t);
  await until("2026-12-28T20:00");

  const [answer] = await takes(reports, machine().daily("2026-12-28"));

  assert.equal(answer?.agrees, true);
});

test("a day's report whose last block isn't the one this server noted differs, long after the chain has dropped it", async (t) => {
  const { reports, until } = await keeping(t);
  await until("2026-12-28T20:00");

  const [answer] = await takes(reports, machine().daily("2026-12-28", { stateRoot: "11".repeat(32) }));

  assert.equal(answer?.agrees, false);
});

test("a restart in the evening still knows where the day before ended", async (t) => {
  const { until, reopened } = await keeping(t);
  await until("2026-12-28T20:00");

  const [answer] = await takes(await reopened(), machine().daily("2026-12-28"));

  assert.equal(answer?.agrees, true);
});

test("a server first started in the evening turns that day's reports down for now, and takes the next day's", async (t) => {
  const { reports, until } = await keeping(t, { clock: at("2026-12-28T20:00"), since: "2026-12-28T20:00" });

  await assert.rejects(reports.take(machine().daily("2026-12-28"), CALLER), isDown);
  await until("2026-12-29T09:00");

  assert.equal((await reports.take(machine().daily("2026-12-29"), CALLER)).agrees, true);
});

test("a server that starts while the chain doesn't answer takes reports once it does", async (t) => {
  const clock = at("2026-12-28T00:10");
  const working = await keeping(t, { clock });
  const { reports, until } = await keeping(t, { clock, nodeUrl: () => (clock.t < at("2026-12-29T00:00").t ? "http://127.0.0.1:1" : working.node.url) });

  await assert.rejects(reports.take(machine().daily("2026-12-28"), CALLER), isDown);
  await until("2026-12-29T09:00");

  assert.equal((await reports.take(machine().daily("2026-12-29"), CALLER)).ok, true);
});

test("the ends of the last thirty-one days are kept, each with its block", async (t) => {
  const { until, byDay } = await keeping(t);

  await until("2027-02-01T09:00");

  const { ends } = JSON.parse(fs.readFileSync(endsIn(byDay), "utf8"));
  assert.deepEqual([ends.length, ends[0].day, ends.at(-1)], [32, "2027-01-01", { day: "2027-02-01", slot: 8927, blockhash: hashOf(8927), stateRoot: rootOf(8927) }]);
});

test("a file of day ends that can't be read, or is another chain's, is started afresh", async (t) => {
  const { byDay, reopened, clock } = await keeping(t);
  clock.t = at("2026-12-28T00:20").t;
  const good = fs.readFileSync(endsIn(byDay), "utf8");

  for (const kept of ["{", JSON.stringify({ ...JSON.parse(good), chain: "another" })]) {
    fs.writeFileSync(endsIn(byDay), kept);
    await reopened();
    assert.equal(fs.readFileSync(endsIn(byDay), "utf8"), good);
  }
});

test("a report sent in the first minutes of a day is compared with the day's end at once, and the chain is searched for it once", async (t) => {
  const { reports, clock, node } = await keeping(t);
  clock.t = at("2026-12-29T00:02").t;
  node.asked.length = 0;

  const answers = await takes(reports, machine().daily("2026-12-29"), machine().daily("2026-12-29"));

  assert.deepEqual(answers.map(({ agrees }) => agrees), [true, true]);
  assert.equal(node.asked.filter((method) => method === "getFirstAvailableBlock").length, 1);
});
