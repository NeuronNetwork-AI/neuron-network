import assert from "node:assert/strict";
import test from "node:test";
import { dayOf, daysBefore, lastBefore } from "../days.ts";

const TIMES = ["2026-12-26T00:00:00Z", "2026-12-26T23:59:59Z", "2026-12-27T00:00:00Z", "2026-12-29T07:00:00Z", "2026-12-29T07:00:01Z"].map((time) => Date.parse(time));

function chainFrom(first: number) {
  const asked: number[] = [];
  const timeOf = async (slot: number): Promise<number | null> => {
    asked.push(slot);
    return slot < first ? null : (TIMES[slot] ?? null);
  };
  return { asked, times: { first: async () => first, tip: async () => TIMES.length - 1, timeOf } };
}

test("the last block before a day is found, also across days without a block", async () => {
  const found = await Promise.all(["2026-12-27", "2026-12-28", "2026-12-29"].map((day) => lastBefore(day, chainFrom(0).times)));

  assert.deepEqual(found, [1, 2, 2]);
});

test("a day without a block yet has no last block before it that is sure", async () => {
  assert.equal(await lastBefore("2026-12-30", chainFrom(0).times), null);
});

test("a day that began before the first block still held has no last block before it, and no block already gone is asked for", async () => {
  const { asked, times } = chainFrom(2);

  assert.deepEqual([await lastBefore("2026-12-27", times), await lastBefore("2026-12-29", times)], [null, 2]);
  assert.ok(asked.every((slot) => slot >= 2));
});

test("days are counted in UTC, across a month and a year", () => {
  assert.equal(dayOf(Date.parse("2026-12-31T23:30:00-01:00")), "2027-01-01");
  assert.equal(daysBefore("2027-01-05", 30), "2026-12-06");
});
