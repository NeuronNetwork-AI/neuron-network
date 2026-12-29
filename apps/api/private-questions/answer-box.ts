import { Bell } from "./bell.ts";
import type { Told } from "./schemas.ts";

const MOST_AT_ONCE = 200;

type Opened = { readonly key: string; readonly question: string; readonly fingerprint: string; readonly locked: string; readonly price: number; readonly now: number };
export type Reading = { readonly told: Told[]; readonly next: number; readonly ended: boolean };

export class AnswerBox {
  readonly key: string;
  readonly question: string;
  readonly fingerprint: string;
  readonly price: number;
  locked: string | null;
  bytes = 0;
  readAt: number;
  endedAt: number | null = null;
  readonly #told: Told[] = [];
  readonly #bytesFrom = new Map<string, number>();
  readonly #bell = new Bell();

  constructor({ key, question, fingerprint, locked, price, now }: Opened) {
    this.key = key;
    this.question = question;
    this.fingerprint = fingerprint;
    this.locked = locked;
    this.price = price;
    this.readAt = now;
  }

  add(told: Told): number {
    const size = JSON.stringify(told).length;
    this.#told.push(told);
    this.bytes += size;
    if ("machine" in told) this.#bytesFrom.set(told.machine, this.bytesFrom(told.machine) + size);
    this.#bell.ring();
    return size;
  }

  bytesFrom(machine: string): number {
    return this.#bytesFrom.get(machine) ?? 0;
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
