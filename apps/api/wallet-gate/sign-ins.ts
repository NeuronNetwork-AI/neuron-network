import { newWords, readWords, verifySignature, type WalletWords, walletBytes, WORDS_COUNT_MS, type WordsToSign, wordsToSign } from "../signatures/index.ts";
import { HolderError } from "./holder-error.ts";
import { type Limits, MINUTE_MS } from "./limits.ts";

export const SIGN_IN = "Sign in as a NEURON holder. This shows that the wallet is yours. Signing costs nothing and moves no funds.";
const CLIENT_WINDOW_MS = 10 * MINUTE_MS;

export type SignedMessage = { message?: unknown; signature?: unknown };
type SignInsOptions = { site: string; chain: () => string; now: () => number; limits: Limits };

export class SignIns {
  readonly used = new Map<string, number>();
  readonly byClient = new Map<string, number[]>();
  #site: string;
  #chain: () => string;
  #now: () => number;
  #limits: Limits;
  #since: number;

  constructor({ site, chain, now, limits }: SignInsOptions) {
    this.#site = site;
    this.#chain = chain;
    this.#now = now;
    this.#limits = limits;
    this.#since = now();
  }

  wordsFor(wallet: unknown): WordsToSign {
    if (typeof wallet !== "string" || !walletBytes(wallet)) throw new HolderError("wallet", 400, "That isn't a Solana wallet address.");
    return wordsToSign(newWords({ site: this.#site, wallet, statement: SIGN_IN, chain: this.#chain(), now: this.#now() }));
  }

  walletThatSigned({ message, signature }: SignedMessage, client: string): string {
    const words = readWords(message);
    if (!words) throw new HolderError("message", 400, "That isn't a sign-in this page made. Try again.");
    this.#checkIsOurs(words);
    if (!this.#isInTime(words)) throw new HolderError("stale", 400, "That took too long to sign. Try again.");
    if (!verifySignature(message as string, signature, words.wallet)) throw new HolderError("signature", 400, "The signature doesn't match the wallet.");
    this.#useOnce(words, client);
    return words.wallet;
  }

  #checkIsOurs({ site, statement, chain }: WalletWords): void {
    if (site !== this.#site) throw new HolderError("site", 400, "That sign-in was made for another site. Try again.");
    if (statement !== SIGN_IN) throw new HolderError("action", 400, "Those words were signed for something else. Try again.");
    if (chain !== this.#chain()) throw new HolderError("chain", 400, "That sign-in was made for another chain. Try again.");
  }

  #isInTime(words: WalletWords): boolean {
    const now = this.#now();
    const [from, until] = [Date.parse(words.issuedAt), Date.parse(words.expiresAt)];
    const hasBegun = from >= this.#since && from <= now + this.#limits.aheadMs;
    return hasBegun && now <= until && until - from <= WORDS_COUNT_MS;
  }

  #useOnce({ wallet, nonce, expiresAt }: WalletWords, client: string): void {
    const use = `${wallet} ${nonce}`;
    if (this.used.has(use)) throw new HolderError("again", 400, "That sign-in was already used. Sign in again.");
    this.#countFor(client, this.#now());
    this.used.set(use, Date.parse(expiresAt));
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
    for (const [use, until] of this.used) if (until < now) this.used.delete(use);
  }
}
