import { randomBytes } from "node:crypto";
import { Bell } from "./bell.ts";
import { PrivateRefusal } from "./refusals.ts";
import type { ToMachine } from "./schemas.ts";

const PASS_BYTES = 32;
const MOST_REFUSED_IN_A_ROW = 5;

export class Session {
  readonly machine: string;
  readonly pass = randomBytes(PASS_BYTES).toString("base64url");
  heardAt: number;
  #orders: ToMachine[] = [];
  #turn = 0;
  #refusedInARow = 0;
  #reply: Promise<ToMachine[]> = Promise.resolve([]);
  readonly #bell = new Bell();

  constructor(machine: string, now: number) {
    this.machine = machine;
    this.heardAt = now;
  }

  order(order: ToMachine): void {
    this.#orders.push(order);
    this.#bell.ring();
  }

  get refusesEverything(): boolean {
    return this.#refusedInARow >= MOST_REFUSED_IN_A_ROW;
  }

  ended(how: "written" | "refused"): void {
    this.#refusedInARow = how === "refused" ? this.#refusedInARow + 1 : 0;
  }

  close(): void {
    this.#bell.ring();
  }

  async nextOrders(longestMs: number): Promise<ToMachine[]> {
    if (this.#orders.length === 0 && longestMs > 0) await this.#bell.wait(longestMs);
    const orders = this.#orders;
    this.#orders = [];
    return orders;
  }

  onTurn(turn: number, take: () => Promise<ToMachine[]>): Promise<ToMachine[]> {
    if (turn === this.#turn + 1) {
      this.#turn = turn;
      this.#reply = take();
    }
    if (turn !== this.#turn) throw new PrivateRefusal("turn");
    return this.#reply;
  }
}
