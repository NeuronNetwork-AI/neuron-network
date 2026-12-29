import { randomBytes, toBase64 } from "../bytes.ts";
import type { LockedQuestion } from "../locked-question.ts";
import { isRefusedAs } from "../post.ts";
import { rest } from "../rest.ts";
import { priceOf } from "../tokens/price.ts";
import type { Told } from "./told.ts";
import { reading } from "./told.ts";
import type { Way } from "../ways/straight.ts";
import type { Purse } from "./purse.ts";

const READ_EVERY_MS = 1000;
const TO_FORGET_MS = 5000;
const NOT_TAKEN = "token";

export type Left = { readonly way: Way; readonly purse: Purse; readonly key: string; readonly locked: LockedQuestion; readonly signal: AbortSignal };
export type FromBox = Told | { readonly tell: "waiting"; readonly ahead: number };

const urlSafe = (base64: string): string => base64.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

export const newKey = (): string => urlSafe(toBase64(randomBytes(32)));

export async function forgetQuestion(way: Way, { key }: { readonly key: string }): Promise<void> {
  await way({ name: "stop", body: { key }, signal: AbortSignal.timeout(TO_FORGET_MS) }).catch(() => undefined);
}

export async function lockAgain(way: Way, { key, locked }: Pick<Left, "key" | "locked">, signal: AbortSignal): Promise<void> {
  await way({ name: "lock-again", body: { key, locked }, signal });
}

export class Box {
  readonly #left: Left;

  constructor(left: Left) {
    this.#left = left;
  }

  async *read(): AsyncGenerator<FromBox> {
    const { way, key, signal } = this.#left;
    for (let from = 0; ; ) {
      const next = rest(READ_EVERY_MS, signal);
      const { told, ahead } = reading.parse(await way({ name: "read", body: { key, from }, signal }));
      if (ahead !== null) yield { tell: "waiting", ahead };
      yield* told;
      from += told.length;
      await next;
    }
  }

  async leave(): Promise<void> {
    try {
      await this.#askWithTokens();
    } catch (error) {
      if (!isRefusedAs(error, NOT_TAKEN)) throw error;
      this.#left.purse.empty();
      await this.#askWithTokens();
    }
  }

  async #askWithTokens(): Promise<void> {
    const { way, purse, key, locked, signal } = this.#left;
    const tokens = (await purse.take(priceOf(locked), signal)).map((token) => urlSafe(toBase64(token)));
    await way({ name: "ask", body: { key, locked }, signal, tokens });
  }
}
