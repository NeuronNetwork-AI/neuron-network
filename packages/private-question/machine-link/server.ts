import { z } from "zod";
import { rest } from "../rest.ts";
import type { Joined, News } from "./program.ts";

const DEADLINE_MS = 30_000;
const MOST_TRIES = 5;
const FIRST_WAIT_MS = 500;
const BUSY = 500;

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
const refused = z.object({ error: z.string(), message: z.string() });

export type Orders = z.infer<typeof orders>["orders"];
export type Turn = { readonly pass: string; readonly turn: number; readonly tells: readonly News[] };

export class Refused extends Error {
  readonly code: string;

  constructor({ error, message }: z.infer<typeof refused>) {
    super(message);
    this.code = error;
  }
}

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

  async #post(name: string, body: object, tries = 1): Promise<unknown> {
    const answer = await this.#send(name, body).catch((error: unknown) => {
      this.#signal.throwIfAborted();
      if (tries >= MOST_TRIES) throw error;
      return null;
    });
    if (answer?.ok) return answer.json();
    if (answer && answer.status < BUSY) throw new Refused(refused.parse(await answer.json()));
    if (tries >= MOST_TRIES) throw new Error(`${this.site} answered ${answer?.status ?? "nothing"} ${tries} times in a row`);
    await rest(FIRST_WAIT_MS * 2 ** tries * (1 + Math.random()), this.#signal);
    this.#signal.throwIfAborted();
    return this.#post(name, body, tries + 1);
  }

  #send(name: string, body: object): Promise<Response> {
    const signal = AbortSignal.any([this.#signal, AbortSignal.timeout(DEADLINE_MS)]);
    const headers = { "content-type": "application/json" };
    return fetch(`${this.site}/feed/private/machine/${name}`, { method: "POST", headers, body: JSON.stringify(body), signal });
  }
}
