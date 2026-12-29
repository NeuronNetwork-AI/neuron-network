const DAY_MS = 24 * 3600_000;
const DATE_CHARS = 10;

export type Day = string;
export type BlockTimes = { tip: () => Promise<number>; timeOf: (slot: number) => Promise<number | null> };

export const startOf = (day: Day): number => Date.parse(`${day}T00:00:00.000Z`);
export const dayOf = (ms: number): Day => new Date(ms).toISOString().slice(0, DATE_CHARS);
export const daysBefore = (day: Day, count: number): Day => dayOf(startOf(day) - count * DAY_MS);

export class DayEnds {
  readonly #blocks: BlockTimes;
  readonly #found = new Map<Day, number>();

  constructor(blocks: BlockTimes) {
    this.#blocks = blocks;
  }

  async lastBefore(day: Day): Promise<number | null> {
    const found = this.#found.get(day) ?? (await this.#find(startOf(day)));
    if (found !== null) this.#found.set(day, found);
    return found;
  }

  async #find(start: number): Promise<number | null> {
    const isBefore = async (slot: number): Promise<boolean> => ((await this.#blocks.timeOf(slot)) ?? 0) < start;
    let before = 0;
    let after = await this.#blocks.tip();
    if (await isBefore(after)) return null;
    while (after - before > 1) {
      const middle = Math.floor((before + after) / 2);
      if (await isBefore(middle)) before = middle;
      else after = middle;
    }
    return before;
  }

  async dayBegunAfter(slot: number): Promise<Day | null> {
    const [ended, next] = await Promise.all([this.#blocks.timeOf(slot), this.#blocks.timeOf(slot + 1)]);
    if (ended === null || next === null || dayOf(ended) === dayOf(next)) return null;
    return dayOf(next);
  }
}
