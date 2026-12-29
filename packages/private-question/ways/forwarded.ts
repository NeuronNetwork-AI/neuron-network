import * as z from "zod/mini";
import type { Bytes } from "../bytes.ts";
import { fromBase64, randomBytes } from "../bytes.ts";
import type { Answer } from "../post.ts";
import { isRefusedAs, paidWith, quietly, untilAnswered } from "../post.ts";
import { suite } from "../suite.ts";
import { sealRequest } from "./envelope.ts";
import { readAnswer, writeRequest } from "./message.ts";
import type { Errand, Way } from "./straight.ts";
import { PRIVATE, straightTo } from "./straight.ts";
import type { WayIn } from "./way-in.ts";
import { readWayIn } from "./way-in.ts";

const OLD_KEY = "way-in";
const shown = z.object({ wayIn: z.pipe(z.base64(), z.transform(fromBase64)) });

function pickOne(forwarders: readonly string[]): string {
  const [random = 0] = new Uint32Array(randomBytes(4).buffer);
  const picked = forwarders[random % forwarders.length];
  if (picked === undefined) throw new Error("There is no forwarder to send a private question through.");
  return picked;
}

async function sendLocked(forwarder: string, wayIn: WayIn, { name, body, signal, token }: Errand): Promise<Answer> {
  const request = writeRequest({ path: `${PRIVATE}${name}`, authorization: paidWith(token), body: JSON.stringify(body) });
  const { sealed, openAnswer } = await sealRequest(suite, wayIn, request);
  const answer = await fetch(forwarder, { ...quietly(signal), headers: { "content-type": "message/ohttp-req" }, body: sealed });
  if (!answer.ok) return { status: answer.status, text: await answer.text() };
  return readAnswer(await openAnswer(new Uint8Array(await answer.arrayBuffer())));
}

export class Forwarders {
  readonly #site: string;
  readonly #forwarders: readonly string[];
  #wayIn: WayIn | null = null;

  constructor(site: string, forwarders: readonly string[]) {
    this.#site = site;
    this.#forwarders = forwarders;
  }

  forOneQuestion(): Way {
    const forwarder = pickOne(this.#forwarders);
    return async (errand) => {
      try {
        return await this.#carry(forwarder, errand);
      } catch (error) {
        if (!isRefusedAs(error, OLD_KEY)) throw error;
        this.#wayIn = null;
        return this.#carry(forwarder, errand);
      }
    };
  }

  async #carry(forwarder: string, errand: Errand): Promise<unknown> {
    const { signal } = errand;
    const wayIn = (this.#wayIn ??= await this.#fetchWayIn(signal));
    return untilAnswered({ to: forwarder, signal, send: () => sendLocked(forwarder, wayIn, errand) });
  }

  async #fetchWayIn(signal: AbortSignal): Promise<WayIn> {
    const { wayIn }: { wayIn: Bytes } = shown.parse(await straightTo(this.#site)({ name: "way-in", body: {}, signal }));
    return readWayIn(wayIn);
  }
}
