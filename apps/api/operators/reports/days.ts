const DAY_MS = 24 * 3600_000;
const DATE_CHARS = 10;

export type Day = string;
export type BlockTimes = { first: () => Promise<number>; tip: () => Promise<number>; timeOf: (slot: number) => Promise<number | null> };

export const startOf = (day: Day): number => Date.parse(`${day}T00:00:00.000Z`);
export const dayOf = (ms: number): Day => new Date(ms).toISOString().slice(0, DATE_CHARS);
export const daysBefore = (day: Day, count: number): Day => dayOf(startOf(day) - count * DAY_MS);

export async function lastBefore(day: Day, { first, tip, timeOf }: BlockTimes): Promise<number | null> {
  const start = startOf(day);
  const isBefore = async (slot: number): Promise<boolean> => ((await timeOf(slot)) ?? 0) < start;
  let [before, after] = await Promise.all([first(), tip()]);
  if ((await isBefore(after)) || !(await isBefore(before))) return null;
  while (after - before > 1) {
    const middle = Math.floor((before + after) / 2);
    if (await isBefore(middle)) before = middle;
    else after = middle;
  }
  return before;
}
