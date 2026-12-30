import { toBase64 } from "../../../packages/private-question/relay/index.ts";
import type { Order, PrivateRelay, WrongMark } from "../../../packages/private-question/relay/index.ts";
import type { Boxes } from "./boxes.ts";
import type { Machines, Resting } from "./machines.ts";
import type { Due } from "./due.ts";
import type { Post } from "./post.ts";
import type { Tester } from "./tester.ts";

export type Carried = { readonly relay: PrivateRelay; readonly boxes: Boxes; readonly machines: Machines; readonly post: Post; readonly due: Due; readonly tester: Tester; readonly onWrong: (mark: WrongMark) => void };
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
    const { machines, relay, due, tester } = this.#carried;
    if (!machines.of(machine)) return;
    if (due.isDue(machine, Date.now())) return tester.begin(machine);
    this.follow(relay.ready(machine));
  }

  leave(machine: string): void {
    const { machines, relay, tester } = this.#carried;
    tester.drop(machine);
    machines.leave(machine);
    this.follow(relay.gone(machine));
  }

  putOut(machine: string, why: Resting): void {
    this.#carried.machines.rest(machine, why, Date.now());
    this.leave(machine);
  }

  #carryOut(order: Order): void {
    const { boxes, post, due, onWrong } = this.#carried;
    switch (order.do) {
      case "answer":
        return this.#handOut(order);
      case "sign":
        return post.send(order.machines, { ...order, machines: [...order.machines] }, { tell: "signature", attempt: order.attempt });
      case "stop":
        return post.stop(order.machines, order.question);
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
          due.doubted(machine);
          this.leave(machine);
        }
        return;
      case "mark-wrong":
        return onWrong(order.mark);
    }
  }

  #handOut({ question, machines }: Extract<Order, { do: "answer" }>): void {
    const locked = this.#carried.boxes.about(question)?.locked;
    if (locked) this.#carried.post.send(machines, { do: "answer", question, locked }, { tell: "start" });
  }

  #deliver({ question, agreed, at }: Delivery): void {
    const signatures = agreed.map(({ machine, signature }) => ({ machine, signature: toBase64(signature) }));
    this.#carried.boxes.end(question, { tell: "answered", at, signatures }, Date.now());
  }

  #dropLate({ question, machine }: Extract<Order, { do: "mark-late" }>): void {
    const { boxes, post } = this.#carried;
    post.forget({ machine, question });
    boxes.tell(question, { tell: "left", machine });
    this.putOut(machine, "resting");
  }
}
