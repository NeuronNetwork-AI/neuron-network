import type { WordsToSign } from "../signatures/index.ts";
import { LIMITS } from "./limits.ts";
import type { Log } from "./outside.ts";
import { type GivenPass, Passes } from "./passes.ts";
import { type SignedMessage, SignIns } from "./sign-ins.ts";

export type WalletSignInOptions = { site: string; chain: () => string; statement: string; file: string | null; now: () => number; log: Log; keepsPlace?: () => ReadonlySet<string> };

export class WalletSignIn {
  #signIns: SignIns;
  #passes: Passes;

  constructor({ file, log, keepsPlace, ...words }: WalletSignInOptions) {
    this.#signIns = new SignIns({ ...words, limits: LIMITS });
    this.#passes = new Passes({ file, now: words.now, limits: LIMITS, log, ...(keepsPlace ? { keepsPlace } : {}) });
  }

  prepare(wallet: unknown): WordsToSign {
    return this.#signIns.wordsFor(wallet);
  }

  signIn(signed: SignedMessage, client: string): GivenPass {
    this.#signIns.sweep();
    this.#passes.sweep();
    return this.#passes.give(this.#signIns.walletThatSigned(signed, client));
  }

  walletOf(pass: unknown): string | null {
    return this.#passes.walletOf(pass);
  }

  signOut(pass: unknown): void {
    const wallet = this.walletOf(pass);
    if (wallet) this.#passes.endAllOf(wallet);
  }
}
