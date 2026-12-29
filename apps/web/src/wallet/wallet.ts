import type { WordsToSign } from "./wordsToSign.ts";

export type SendOptions = {
  readonly preflightCommitment?: string;
  readonly skipPreflight?: boolean;
};

export type ConnectedWallet = {
  readonly name: string;
  readonly address: string;
  readonly sign: (message: Uint8Array) => Promise<Uint8Array>;
  readonly signWords: (words: WordsToSign) => Promise<Uint8Array>;
  readonly send: ((transaction: Uint8Array, options?: SendOptions) => Promise<Uint8Array>) | null;
};

export type ConnectMode = "ask" | "silent";

export type WalletChoice = {
  readonly name: string;
  readonly icon: string | null;
  readonly connect: (mode: ConnectMode) => Promise<ConnectedWallet>;
};
