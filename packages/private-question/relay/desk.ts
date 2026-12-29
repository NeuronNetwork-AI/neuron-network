import { shuffled } from "../shuffled.ts";
import type { Waiting } from "./line.ts";
import { Line } from "./line.ts";

export type Start = { readonly question: string; readonly machines: readonly string[] };

export class Desk {
  readonly #free = new Set<string>();
  readonly #line = new Line();

  startOrWait(waiting: Waiting): Start | null {
    const machines = this.#pickFor(waiting);
    if (machines === null) this.#line.add(waiting);
    return machines && { question: waiting.question, machines };
  }

  ready(machine: string): Start | null {
    this.#free.add(machine);
    const next = this.#line.earliestNaming(machine, (waiting) => this.#freeFor(waiting).length >= waiting.needs);
    if (next === null) return null;
    this.#line.remove(next);
    const machines = this.#pickFor(next);
    return machines && { question: next.question, machines };
  }

  gone(machine: string): void {
    this.#free.delete(machine);
  }

  withdraw(waiting: Waiting): void {
    this.#line.remove(waiting);
  }

  aheadOf(waiting: Waiting): number {
    return this.#line.aheadOf(waiting);
  }

  #freeFor({ machines }: Waiting): string[] {
    return [...machines].filter((machine) => this.#free.has(machine));
  }

  #pickFor(waiting: Waiting): readonly string[] | null {
    const free = this.#freeFor(waiting);
    if (free.length < waiting.needs) return null;
    const picked = shuffled(free).slice(0, waiting.needs);
    for (const machine of picked) this.#free.delete(machine);
    return picked;
  }
}
