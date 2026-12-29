import { toBase64 } from "../../../packages/private-question/relay/index.ts";
import type { Order, PrivateRelay, WrongMark } from "../../../packages/private-question/relay/index.ts";
import type { Boxes } from "./boxes.ts";
import type { Machines } from "./machines.ts";
import type { Owed, What } from "./owed.ts";
import type { ToMachine } from "./schemas.ts";

const TO_START_MS = 30_000;
const TO_SIGN_MS = 10_000;
const START: What = { tell: "start" };

export type Carried = { readonly relay: PrivateRelay; readonly boxes: Boxes; readonly machines: Machines; readonly owed: Owed; readonly onWrong: (mark: WrongMark) => void };
type Delivery = Extract<Order, { do: "deliver" }>;

export class Courier {
  readonly #carried: Carried;

  constructor(carried: Carried) {
    this.#carried = carried;
  }

  follow(orders: readonly Order[]): void {
    const stopped = orders.flatMap((order) => (order.do === "stop" ? order.machines : []));
    for (const order of orders) this.#carryOut(order);
    for (const machine of stopped) this.free(machine);
  }

  free(machine: string): void {
    const { machines, relay } = this.#carried;
    if (machines.of(machine)) this.follow(relay.ready(machine));
  }

  leave(machine: string): void {
    const { machines, relay } = this.#carried;
    machines.leave(machine);
    this.follow(relay.gone(machine));
  }

  rest(machine: string): void {
    this.#carried.machines.rest(machine, Date.now());
    this.leave(machine);
  }

  #carryOut(order: Order): void {
    const { boxes, machines, onWrong } = this.#carried;
    switch (order.do) {
      case "answer":
        return this.#handOut(order);
      case "sign":
        return this.#send(order.machines, { ...order, machines: [...order.machines] }, { tell: "signature", attempt: order.attempt });
      case "stop":
        return this.#stop(order);
      case "deliver":
        return this.#deliver(order);
      case "check-again":
        return boxes.tell(order.question, { tell: "checked-again" });
      case "tell-no-answer":
        return boxes.end(order.question, { tell: "no-answer", why: order.why }, Date.now());
      case "pass-over":
        return boxes.tell(order.question, { tell: "left", machine: order.machine });
      case "mark-late":
        return this.#dropLate(order);
      case "retest":
        for (const machine of order.machines) {
          machines.keepOut(machine);
          this.leave(machine);
        }
        return;
      case "mark-wrong":
        return onWrong(order.mark);
    }
  }

  #handOut({ question, machines }: Extract<Order, { do: "answer" }>): void {
    const locked = this.#carried.boxes.about(question)?.locked;
    if (locked) this.#send(machines, { do: "answer", question, locked }, START);
  }

  #send(to: readonly string[], order: ToMachine, what: What): void {
    const { machines, owed } = this.#carried;
    const by = Date.now() + (what.tell === "start" ? TO_START_MS : TO_SIGN_MS);
    for (const machine of to) {
      owed.expect({ machine, question: order.question }, what, by);
      machines.of(machine)?.order(order);
    }
  }

  #stop({ question, machines: writing }: Extract<Order, { do: "stop" }>): void {
    const { machines, owed } = this.#carried;
    for (const machine of writing) {
      owed.settle({ machine, question });
      machines.of(machine)?.order({ do: "stop", question });
    }
  }

  #deliver({ question, agreed, at }: Delivery): void {
    const signatures = agreed.map(({ machine, signature }) => ({ machine, signature: toBase64(signature) }));
    this.#carried.boxes.end(question, { tell: "answered", at, signatures }, Date.now());
  }

  #dropLate({ question, machine }: Extract<Order, { do: "mark-late" }>): void {
    const { boxes, owed } = this.#carried;
    owed.settle({ machine, question });
    boxes.tell(question, { tell: "left", machine });
    this.rest(machine);
  }
}
