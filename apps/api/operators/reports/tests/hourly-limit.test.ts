import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { dataDirWith } from "../../tests/fixtures/served.ts";
import { KeptReports } from "../kept-reports.ts";
import { at, CHAIN, machine } from "./a-chain.ts";
import type { Machine } from "./a-chain.ts";

const differing = (who: Machine, slot: number) => ({ type: "report" as const, at: "2026-12-28", id: `${who.key}${slot}`, key: who.key, agrees: true, ...who.differing("2026-12-28", slot) });
const ordinary = (who: Machine) => ({ ...differing(who, 0), id: who.key, ...who.daily("2026-12-28") });

function keptAt(t: TestContext, clock: { t: number }): KeptReports {
  const file = path.join(dataDirWith(t), "operators.jsonl");
  return new KeptReports({ published: file, waiting: `${file}.today` }, { chain: CHAIN, oddAfter: 3, maxBytes: 1e9, now: () => clock.t, log: () => {} });
}

test("once the hour's reports are used up, a known machine may still send its day's report and its day's difference", (t) => {
  const clock = at("2026-12-28T09:00");
  const kept = keptAt(t, clock);
  const flood = Array.from({ length: 150 }, () => machine()).flatMap((who, n) => Array.from({ length: 8 }, (_, i) => ({ who, slot: 3001 + i, client: `2.2.2.${Math.floor(n / 5)}` })));
  const [last, first, known, newcomer] = [flood[1199], flood[0], machine(), machine()];
  assert.ok(last && first);
  kept.add(ordinary(known), "1.1.1.1");
  for (const { who, slot, client } of flood.slice(0, 1199)) kept.add(differing(who, slot), client);

  assert.throws(() => kept.add(differing(last.who, last.slot), last.client), { code: "hour", retryIn: 3600 });
  assert.throws(() => kept.add(ordinary(newcomer), "3.3.3.3"), { code: "hour" });
  kept.add(differing(known, 3900), "1.1.1.1");
  kept.add(ordinary(first.who), first.client);
  clock.t += 3600_000;
  kept.add(ordinary(newcomer), "3.3.3.3");

  assert.deepEqual(kept.pending().map(({ key }) => key), [newcomer.key]);
});

test("one machine may tell of eight differing blocks a day, and nobody else waits for it", (t) => {
  const clock = at("2026-12-28T09:00");
  const kept = keptAt(t, clock);
  const [flooding, newcomer] = [machine(), machine()];
  for (let slot = 3001; slot <= 3008; slot++) kept.add(differing(flooding, slot), "2.2.2.2");

  assert.throws(() => kept.add(differing(flooding, 3009), "2.2.2.2"), { code: "hour", retryIn: 54_000, message: "This machine has reported as many differing blocks today as are taken." });
  kept.add(differing(flooding, 3008), "2.2.2.2");
  kept.add(ordinary(newcomer), "3.3.3.3");

  assert.deepEqual(kept.pending().map(({ key }) => key), [newcomer.key]);
});

test("a machine that told of eight differing blocks yesterday may tell of another today", (t) => {
  const clock = at("2026-12-28T09:00");
  const kept = keptAt(t, clock);
  const who = machine();
  for (let slot = 3001; slot <= 3008; slot++) kept.add(differing(who, slot), "2.2.2.2");
  clock.t = at("2026-12-29T09:00").t;

  assert.doesNotThrow(() => kept.add({ ...differing(who, 3009), at: "2026-12-29" }, "2.2.2.2"));
});
