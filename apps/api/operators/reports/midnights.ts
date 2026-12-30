import { startOf } from "./days.ts";
import type { Day } from "./days.ts";

export type Seen = { at: number; slot: number };

function newestSoFar(seen: readonly Seen[]): Seen[] {
  const newest: Seen[] = [];
  for (const one of seen) if (one.slot > (newest.at(-1)?.slot ?? -1)) newest.push(one);
  return newest;
}

export function slotsAtMidnight(seen: readonly Seen[]): (day: Day) => number | null {
  const newest = newestSoFar(seen);
  return (day) => {
    const start = startOf(day);
    const after = newest.find(({ at }) => at >= start);
    const before = newest.findLast(({ at }) => at < start);
    if (!before || !after) return null;
    const share = (start - before.at) / (after.at - before.at);
    return Math.floor(before.slot + (after.slot - before.slot) * share);
  };
}
