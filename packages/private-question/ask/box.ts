import { randomBytes, toBase64 } from "../bytes.ts";
import type { LockedQuestion } from "../locked-question.ts";
import { post, Refused } from "../post.ts";
import { rest } from "../rest.ts";
import type { Told } from "./told.ts";
import { reading } from "./told.ts";
import type { Purse } from "./purse.ts";

const READ_EVERY_MS = 1000;
const TO_FORGET_MS = 5000;
const MOST_TIMES_ASKED = 3;
const GONE = "box";
const NOT_TAKEN = "token";

export type Left = { readonly site: string; readonly purse: Purse; readonly locked: LockedQuestion; readonly signal: AbortSignal };
export type FromBox = Told | { readonly tell: "waiting"; readonly ahead: number } | { readonly tell: "asked-again" };

const isRefusedAs = (error: unknown, code: string): boolean => error instanceof Refused && error.code === code;

const urlSafe = (base64: string): string => base64.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

export class Box {
  readonly #key = urlSafe(toBase64(randomBytes(32)));
  readonly #left: Left;

  constructor(left: Left) {
    this.#left = left;
  }

  async *read(): AsyncGenerator<FromBox> {
    for (let asked = 1; ; asked += 1) {
      await this.#ask();
      try {
        yield* this.#readOn();
      } catch (error) {
        if (!isRefusedAs(error, GONE) || asked >= MOST_TIMES_ASKED) throw error;
        yield { tell: "asked-again" };
      }
    }
  }

  async forget(): Promise<void> {
    await this.#post("stop", {}, AbortSignal.timeout(TO_FORGET_MS)).catch(() => undefined);
  }

  async *#readOn(): AsyncGenerator<FromBox> {
    for (let from = 0; ; ) {
      const next = rest(READ_EVERY_MS, this.#left.signal);
      const { told, ahead } = reading.parse(await this.#post("read", { from }));
      if (ahead !== null) yield { tell: "waiting", ahead };
      yield* told;
      from += told.length;
      await next;
    }
  }

  async #ask(): Promise<void> {
    const { purse } = this.#left;
    try {
      await this.#askWithToken();
    } catch (error) {
      if (!isRefusedAs(error, NOT_TAKEN)) throw error;
      purse.empty();
      await this.#askWithToken();
    }
  }

  async #askWithToken(): Promise<void> {
    const { site, purse, locked, signal } = this.#left;
    const token = urlSafe(toBase64(await purse.take(signal)));
    await post({ url: `${site}/feed/private/ask`, body: { key: this.#key, locked }, signal, token });
  }

  #post(name: string, body: object, signal = this.#left.signal): Promise<unknown> {
    return post({ url: `${this.#left.site}/feed/private/${name}`, body: { key: this.#key, ...body }, signal });
  }
}
