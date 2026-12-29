import assert from "node:assert/strict";
import test from "node:test";
import { slotsAtMidnight } from "../midnights.ts";

const seen = (time: string, slot: number) => ({ at: Date.parse(`${time}:00Z`), slot });

test("the block at midnight lies between the reports on either side of it, by how far midnight is from each", () => {
  const slotAt = slotsAtMidnight([seen("2026-12-26T18:00", 1000), seen("2026-12-27T18:00", 1400)]);

  assert.equal(slotAt("2026-12-27"), 1100);
});

test("a machine that was behind doesn't move the block at midnight", () => {
  const slotAt = slotsAtMidnight([seen("2026-12-26T18:00", 1000), seen("2026-12-26T23:59", 200), seen("2026-12-27T00:01", 300), seen("2026-12-27T18:00", 1400)]);

  assert.equal(slotAt("2026-12-27"), 1100);
});

test("a midnight with reports on one side only has no block", () => {
  const slotAt = slotsAtMidnight([seen("2026-12-26T18:00", 1000), seen("2026-12-27T18:00", 1400)]);

  assert.deepEqual([slotAt("2026-12-26"), slotAt("2026-12-28"), slotsAtMidnight([])("2026-12-27")], [null, null, null]);
});
