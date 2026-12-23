const KEYS_BEFORE_FIRST_CLEAN = 20_000;

export class RecentTimes {
  readonly #windowMs: number;
  readonly #times = new Map<string, number[]>();
  #cleanAbove = KEYS_BEFORE_FIRST_CLEAN;

  constructor(windowMs: number) {
    this.#windowMs = windowMs;
  }

  get size(): number {
    return this.#times.size;
  }

  of(key: string, now: number): number[] {
    return (this.#times.get(key) ?? []).filter((at) => this.#isRecent(at, now));
  }

  add(key: string, at: number, now: number): void {
    if (!this.#isRecent(at, now)) return;
    this.#times.set(key, [...this.of(key, now), at]);
    if (this.#times.size > this.#cleanAbove) this.#clean(now);
  }

  #isRecent(at: number, now: number): boolean {
    return now - at < this.#windowMs;
  }

  #clean(now: number): void {
    for (const key of this.#times.keys()) if (!this.of(key, now).length) this.#times.delete(key);
    this.#cleanAbove = Math.max(KEYS_BEFORE_FIRST_CLEAN, 2 * this.#times.size);
  }
}
