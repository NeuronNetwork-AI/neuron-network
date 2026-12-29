import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { dataDirWith } from "../../tests/fixtures/served.ts";
import { KeptReports } from "../kept-reports.ts";
import { at, CHAIN, machine } from "./a-chain.ts";
import type { Machine } from "./a-chain.ts";

const differing = (who: Machine, slot: number) => ({ type: "report" as const, at: "2026-12-28", id: `${who.key}${slot}`, key: who.key, agrees: true, ...who.differing("2026-12-28", slot) });
const ordinary = (who: Machine) => ({ ...differing(who, 0), id: who.key, ...who.daily("2026-12-28") });

test("once the hour's reports are used up, a known machine may still send its day's report and its day's difference", (t) => {
  const clock = at("2026-12-28T09:00");
  const file = path.join(dataDirWith(t), "operators.jsonl");
  const kept = new KeptReports({ published: file, waiting: `${file}.today` }, { chain: CHAIN, oddAfter: 3, maxBytes: 1e9, now: () => clock.t });
  const [flooding, known, newcomer] = [machine(), machine(), machine()];
  kept.add(ordinary(known), "1.1.1.1");
  for (let slot = 1001; slot <= 2199; slot++) kept.add(differing(flooding, slot), "2.2.2.2");

  assert.throws(() => kept.add(differing(flooding, 2200), "2.2.2.2"), { code: "hour", retryIn: 3600 });
  assert.throws(() => kept.add(ordinary(newcomer), "3.3.3.3"), { code: "hour" });
  kept.add(differing(known, 3900), "1.1.1.1");
  kept.add(ordinary(flooding), "2.2.2.2");
  clock.t += 3600_000;
  kept.add(ordinary(newcomer), "3.3.3.3");

  assert.deepEqual(kept.pending().map(({ key }) => key), [newcomer.key]);
});
