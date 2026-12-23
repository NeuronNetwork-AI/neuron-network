import { verifySignature, walletBytes } from "../signatures/index.ts";
import { HolderError } from "./holder-error.ts";
import { type Limits, MINUTE_MS } from "./limits.ts";
import { buildSignIn, parseSignIn } from "./sign-in-message.ts";

const CLIENT_WINDOW_MS = 10 * MINUTE_MS;

export type SignedMessage = { message?: unknown; signature?: unknown };

export class SignIns {
  readonly used = new Map<string, number>();
  readonly byClient = new Map<string, number[]>();
  #chain: () => string;
  #now: () => number;
  #limits: Limits;

  constructor({ chain, now, limits }: { chain: () => string; now: () => number; limits: Limits }) {
    this.#chain = chain;
    this.#now = now;
    this.#limits = limits;
  }

  messageFor(wallet: unknown): string {
    if (typeof wallet !== "string" || !walletBytes(wallet)) throw new HolderError("wallet", 400, "That isn't a Solana wallet address.");
    return buildSignIn({ wallet, chain: this.#chain(), time: new Date(this.#now()).toISOString() });
  }

  walletThatSigned({ message, signature }: SignedMessage, client: string): string {
    const fields = parseSignIn(message);
    if (!fields || typeof message !== "string") throw new HolderError("message", 400, "That isn't a sign-in this page made. Try again.");
    if (fields.chain !== this.#chain()) throw new HolderError("chain", 400, "That sign-in was made for another chain. Try again.");
    const now = this.#now();
    const at = Date.parse(fields.time);
    if (!(at >= now - this.#limits.freshMs && at <= now + this.#limits.aheadMs)) throw new HolderError("stale", 400, "That took too long to sign. Try again.");
    if (typeof signature !== "string" || !verifySignature(message, signature, fields.wallet)) throw new HolderError("signature", 400, "The signature doesn't match the wallet.");
    if (this.used.has(signature)) throw new HolderError("again", 400, "That sign-in was already used. Sign in again.");
    this.#countFor(client, now);
    this.used.set(signature, at);
    return fields.wallet;
  }

  #countFor(client: string, now: number): void {
    const recent = (this.byClient.get(client) ?? []).filter((at) => now - at < CLIENT_WINDOW_MS);
    this.byClient.set(client, recent);
    if (recent.length >= this.#limits.clientPer10Min) throw new HolderError("rate", 429, "That's a lot of sign-ins from one place. Try again in a few minutes.", 300);
    recent.push(now);
  }

  sweep(): void {
    const now = this.#now();
    for (const [client, times] of this.byClient) if (!times.some((at) => now - at < CLIENT_WINDOW_MS)) this.byClient.delete(client);
    for (const [signature, at] of this.used) if (at < now - this.#limits.freshMs) this.used.delete(signature);
  }
}
