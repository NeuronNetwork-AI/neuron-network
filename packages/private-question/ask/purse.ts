import * as z from "zod/mini";
import { fromBase64, toBase64 } from "../bytes.ts";
import type { Bytes } from "../bytes.ts";
import { blindTokens, finishTokens } from "../tokens/buying.ts";
import type { Way } from "../ways/straight.ts";

const bytes = z.pipe(z.base64(), z.transform(fromBase64));
const till = z.object({ key: bytes });
const signed = z.object({ response: bytes });

export type ConfirmKey = (key: Bytes) => Promise<void>;

export const trustingTheSite: ConfirmKey = async () => undefined;

export class Purse {
  readonly #way: Way;
  readonly #confirm: ConfirmKey;
  #tokens: Bytes[] = [];

  constructor(way: Way, confirm: ConfirmKey) {
    this.#way = way;
    this.#confirm = confirm;
  }

  async fill(signal: AbortSignal): Promise<void> {
    if (this.#tokens.length === 0) await this.#fetchMore(signal);
  }

  async #fetchMore(signal: AbortSignal): Promise<void> {
    const { key } = till.parse(await this.#way({ name: "till", body: {}, signal }));
    await this.#confirm(key);
    const { request, kept } = await blindTokens(key);
    const { response } = signed.parse(await this.#way({ name: "tokens", body: { request: toBase64(request) }, signal }));
    this.#tokens.push(...finishTokens(key, kept, response));
  }

  async take(count: number, signal: AbortSignal): Promise<Bytes[]> {
    while (this.#tokens.length < count) await this.#fetchMore(signal);
    return this.#tokens.splice(-count);
  }

  empty(): void {
    this.#tokens = [];
  }
}
