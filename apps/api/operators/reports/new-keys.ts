import { OperatorError } from "./refusals.ts";

const DAY_MS = 24 * 3600_000;
const PER_CLIENT = 5;
const MOST_KEYS = 5000;
const CLIENTS_KEPT = 20_000;

export class NewKeys {
  readonly #countedAt = new Map<string, number[]>();

  count(client: string, { now, known }: { now: number; known: number }): void {
    if (known >= MOST_KEYS) throw new OperatorError("full");
    const isToday = (at: number): boolean => now - at < DAY_MS;
    const today = (this.#countedAt.get(client) ?? []).filter(isToday);
    if (today.length >= PER_CLIENT) throw new OperatorError("rate");
    this.#countedAt.set(client, [...today, now]);
    if (this.#countedAt.size <= CLIENTS_KEPT) return;
    for (const [other, ats] of this.#countedAt) if (!ats.some(isToday)) this.#countedAt.delete(other);
  }
}
