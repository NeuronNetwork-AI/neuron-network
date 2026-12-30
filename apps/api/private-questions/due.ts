import { randomInt } from "node:crypto";

const MINUTE_MS = 60_000;
const SOONEST_MS = 10 * MINUTE_MS;
const LATEST_MS = 110 * MINUTE_MS;
const AFTER_A_DOUBT = 3;

type Passed = { readonly at: number; next: number };

export class Due {
  readonly #owes = new Map<string, number>();
  readonly #passed = new Map<string, Passed>();

  joined(machine: string): void {
    this.#owes.set(machine, this.#owes.get(machine) ?? 1);
  }

  doubted(machine: string): void {
    this.#owes.set(machine, AFTER_A_DOUBT);
  }

  refused(machine: string): void {
    const passed = this.#passed.get(machine);
    if (passed) passed.next = passed.at + SOONEST_MS;
  }

  passed(machine: string, now: number): void {
    const owes = (this.#owes.get(machine) ?? 1) - 1;
    if (owes > 0) this.#owes.set(machine, owes);
    else this.#owes.delete(machine);
    this.#passed.set(machine, { at: now, next: now + randomInt(SOONEST_MS, LATEST_MS) });
  }

  isDue(machine: string, now: number): boolean {
    return this.#owes.has(machine) || now >= (this.#passed.get(machine)?.next ?? 0);
  }
}
