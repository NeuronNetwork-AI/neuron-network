import { describe, expect, it } from "vite-plus/test";
import type { Shape } from "../../shape.ts";
import { ICONS } from "./icons.ts";

const COUNT = 4096;
const ROOM = 1.1;

function furthestOf({ place }: Shape): number {
  return place.reduce(
    (most, value, index) => (index % 4 < 2 ? Math.max(most, Math.abs(value)) : most),
    0,
  );
}

describe.each(Object.entries(ICONS))("the %s", (_, make) => {
  it("fills its frame without leaving it", () => {
    const furthest = furthestOf(make(COUNT));

    expect(furthest).toBeGreaterThan(0.7);
    expect(furthest).toBeLessThanOrEqual(ROOM);
  });

  it("gives every grain a place, a face and a colour", () => {
    const { place, face, ink } = make(COUNT);

    expect([place.length, face.length, ink.length]).toEqual([16_384, 16_384, 16_384]);
    expect([...place, ...face, ...ink].every(Number.isFinite)).toBe(true);
  });
});
