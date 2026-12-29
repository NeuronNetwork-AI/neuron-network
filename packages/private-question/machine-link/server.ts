import { z } from "zod";
import { post } from "../post.ts";
import type { Joined, News } from "./program.ts";

const question = z.string();
const machine = z.string();
const orders = z.object({
  orders: z.array(
    z.discriminatedUnion("do", [
      z.object({ do: z.literal("answer"), question, locked: z.string() }),
      z.object({ do: z.literal("sign"), question, attempt: z.int(), machines: z.tuple([machine, machine]), at: z.int() }),
      z.object({ do: z.literal("stop"), question }),
    ]),
  ),
});
const joinedAnswer = z.object({ pass: z.string() });

export type Orders = z.infer<typeof orders>["orders"];
export type Turn = { readonly pass: string; readonly turn: number; readonly tells: readonly News[] };

export class Server {
  readonly site: string;
  readonly #signal: AbortSignal;

  constructor(site: string, signal: AbortSignal) {
    this.site = site;
    this.#signal = signal;
  }

  async join(machine: string, { at, signature }: Joined): Promise<string> {
    return joinedAnswer.parse(await this.#post("join", { machine, at, signature })).pass;
  }

  async turn(turn: Turn): Promise<Orders> {
    return orders.parse(await this.#post("turn", turn)).orders;
  }

  #post(name: string, body: object): Promise<unknown> {
    return post({ url: `${this.site}/feed/private/machine/${name}`, body, signal: this.#signal });
  }
}
