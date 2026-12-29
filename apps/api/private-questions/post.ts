import type { Machines } from "./machines.ts";
import type { Debt, Owed, What } from "./owed.ts";
import type { ToMachine } from "./schemas.ts";

const TO_START_MS = 30_000;
const TO_SIGN_MS = 10_000;

export class Post {
  readonly #machines: Machines;
  readonly #owed: Owed;

  constructor(machines: Machines, owed: Owed) {
    this.#machines = machines;
    this.#owed = owed;
  }

  send(to: readonly string[], order: ToMachine, what: What): void {
    const by = Date.now() + (what.tell === "start" ? TO_START_MS : TO_SIGN_MS);
    for (const machine of to) {
      this.#owed.expect({ machine, question: order.question }, what, by);
      this.#machines.of(machine)?.order(order);
    }
  }

  stop(machines: readonly string[], question: string): void {
    for (const machine of machines) {
      this.forget({ machine, question });
      this.#machines.of(machine)?.order({ do: "stop", question });
    }
  }

  forget(debt: Debt): void {
    this.#owed.settle(debt);
  }
}
