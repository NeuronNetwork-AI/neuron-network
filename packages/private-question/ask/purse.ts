import * as z from "zod/mini";
import { fromBase64, toBase64 } from "../bytes.ts";
import type { Bytes } from "../bytes.ts";
import { post } from "../post.ts";
import { blindTokens, finishTokens } from "../tokens/buying.ts";

const bytes = z.pipe(z.base64(), z.transform(fromBase64));
const till = z.object({ key: bytes });
const signed = z.object({ response: bytes });

export class Purse {
  readonly #site: string;
  #tokens: Bytes[] = [];

  constructor(site: string) {
    this.#site = site;
  }

  async fill(signal: AbortSignal): Promise<void> {
    if (this.#tokens.length > 0) return;
    const { key } = till.parse(await post({ url: `${this.#site}/feed/private/till`, body: {}, signal }));
    const { request, kept } = await blindTokens(key);
    const { response } = signed.parse(await post({ url: `${this.#site}/feed/private/tokens`, body: { request: toBase64(request) }, signal }));
    this.#tokens = finishTokens(key, kept, response);
  }

  async take(signal: AbortSignal): Promise<Bytes> {
    await this.fill(signal);
    const token = this.#tokens.pop();
    return token ?? this.take(signal);
  }

  empty(): void {
    this.#tokens = [];
  }
}
