import assert from "node:assert/strict";
import test from "node:test";
import { DayEnds, dayOf, daysBefore } from "../days.ts";

const TIMES = ["2026-12-26T00:00:00Z", "2026-12-26T23:59:59Z", "2026-12-27T00:00:00Z", "2026-12-29T07:00:00Z", "2026-12-29T07:00:01Z"].map((time) => Date.parse(time));
const ends = (times = TIMES) => new DayEnds({ tip: async () => times.length - 1, timeOf: async (slot) => times[slot] ?? null });

test("the last block before a day is found, also across days without a block", async () => {
  const found = await Promise.all(["2026-12-27", "2026-12-28", "2026-12-29"].map((day) => ends().lastBefore(day)));

  assert.deepEqual(found, [1, 2, 2]);
});

test("a day without a block yet has no last block before it that is sure", async () => {
  assert.equal(await ends().lastBefore("2026-12-30"), null);
});

test("a day's end is asked for again once the day has begun", async () => {
  const times = [...TIMES];
  const sure = ends(times);
  assert.equal(await sure.lastBefore("2026-12-30"), null);

  times.push(Date.parse("2026-12-30T00:00:01Z"));

  assert.equal(await sure.lastBefore("2026-12-30"), 4);
});

test("only the last block of a day begins another", async () => {
  const begun = await Promise.all([0, 1, 2, 3, 4].map((slot) => ends().dayBegunAfter(slot)));

  assert.deepEqual(begun, [null, "2026-12-27", "2026-12-29", null, null]);
});

test("days are counted in UTC, across a month and a year", () => {
  assert.equal(dayOf(Date.parse("2026-12-31T23:30:00-01:00")), "2027-01-01");
  assert.equal(daysBefore("2027-01-05", 30), "2026-12-06");
});
