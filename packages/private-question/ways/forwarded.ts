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
const OLD_KEY_STATUS = 401;
const SITE_CHANGED_ITS_KEY = JSON.stringify({ error: OLD_KEY, message: "This question can't be locked for the site right now. Try again." });
const shown = z.object({ wayIn: z.pipe(z.base64(), z.transform(fromBase64)) });

function pickOne(forwarders: readonly string[]): string {
  const [random = 0] = new Uint32Array(randomBytes(4).buffer);
  const picked = forwarders[random % forwarders.length];
  if (picked === undefined) throw new Error("There is no forwarder to send a private question through.");
  return picked;
}

const saidInTheOpen = (status: number): Answer => ({ status, text: status === OLD_KEY_STATUS ? SITE_CHANGED_ITS_KEY : "" });

async function sendLocked(forwarder: string, wayIn: WayIn, { name, body, signal, tokens }: Errand): Promise<Answer> {
  const request = writeRequest({ path: `${PRIVATE}${name}`, authorization: paidWith(tokens), body: JSON.stringify(body) });
  const { sealed, openAnswer } = await sealRequest(suite, wayIn, request);
  const answer = await fetch(forwarder, { ...quietly(signal), headers: { "content-type": "message/ohttp-req" }, body: sealed });
  if (!answer.ok) return saidInTheOpen(answer.status);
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
    let hasNewKey = false;
    return async (errand) => {
      try {
        return await this.#carry(forwarder, errand);
      } catch (error) {
        if (hasNewKey || !isRefusedAs(error, OLD_KEY)) throw error;
        hasNewKey = true;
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
