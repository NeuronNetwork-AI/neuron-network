import { Bell } from "./bell.ts";
import type { Told } from "./schemas.ts";

const MOST_AT_ONCE = 200;

export type Reading = { readonly told: Told[]; readonly next: number; readonly ended: boolean };

export class AnswerBox {
  readonly key: string;
  readonly question: string;
  locked: string | null;
  bytes = 0;
  readAt: number;
  endedAt: number | null = null;
  readonly #told: Told[] = [];
  readonly #bell = new Bell();

  constructor({ key, question, locked, now }: { key: string; question: string; locked: string; now: number }) {
    this.key = key;
    this.question = question;
    this.locked = locked;
    this.readAt = now;
  }

  add(told: Told): number {
    const size = JSON.stringify(told).length;
    this.#told.push(told);
    this.bytes += size;
    this.#bell.ring();
    return size;
  }

  end(now: number): void {
    this.locked = null;
    this.endedAt = now;
  }

  async read(from: number, longestMs: number): Promise<Reading> {
    const isUpToDate = from >= this.#told.length;
    if (isUpToDate && this.endedAt === null) await this.#bell.wait(longestMs);
    const told = this.#told.slice(from, from + MOST_AT_ONCE);
    const next = from + told.length;
    return { told, next, ended: this.endedAt !== null && next >= this.#told.length };
  }
}
