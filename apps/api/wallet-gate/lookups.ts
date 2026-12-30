import { MINUTE_MS } from "./limits.ts";

export class Lookups {
  #perMinute: number;
  #now: () => number;
  #takenAt: number[] = [];

  constructor({ perMinute, now }: { perMinute: number; now: () => number }) {
    this.#perMinute = perMinute;
    this.#now = now;
  }

  take(): boolean {
    const now = this.#now();
    this.#takenAt = this.#takenAt.filter((at) => now - at < MINUTE_MS);
    if (this.#takenAt.length >= this.#perMinute) return false;
    this.#takenAt.push(now);
    return true;
  }
}
