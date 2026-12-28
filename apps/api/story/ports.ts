import type { Connection, Keypair, PublicKey } from "@solana/web3.js";

export type SessionState = { nPrompt: number; done: number; tokens: number[] };
export type Progress = { sent: number; writing: boolean };
export type Answer = { tokens: number[]; done: number; sent: number; ms: number; slots: number[] };
export type Listener = { onTokens: (tokens: number[]) => void; onProgress?: (progress: Progress) => void };
export type ChainModel = { address: PublicKey; parts: PublicKey[]; vocab: Uint8Array[] };

export type StorySession = {
  readonly session: PublicKey;
  readonly model: { readonly vocab: readonly Uint8Array[] };
  readonly kv?: PublicKey[];
  append: (tokens: number[], maxNew: number, cosigners: Keypair[]) => Promise<string>;
  rewind: (tokens: number) => Promise<unknown>;
  run: (listener: Listener) => Promise<Answer>;
  read: () => Promise<SessionState>;
  close: () => Promise<unknown>;
  text: (tokens: number[]) => string;
};

export type Sampling = { temp: number; minP: number; repeat: number; repeatWindow: number };
export type FirstTurn = { prompt: number[]; maxNew: number; sampling: Sampling & { seed: number }; cosigners: Keypair[] };
export type Llm = { fundStepPayer: () => Promise<unknown> };
export type SessionMaker = {
  create(llm: Llm, model: ChainModel, first: FirstTurn): Promise<StorySession & { readonly lastTx: string }>;
  attach(llm: Llm, model: ChainModel, address: PublicKey): Promise<StorySession>;
};

export type Chain = {
  llm: Llm;
  model: ChainModel;
  keys: { voices: Record<string, Keypair> } | null;
  node: {
    fresh: boolean;
    url: string;
    program: PublicKey;
    genesis: { genesis_blockhash: string };
    connection: Pick<Connection, "getSlot">;
  };
};

export type ModelInfo = { name: string; fingerprint: string; blob_len: number; max_seq: number; bos: number };

export type Guest = { wallet: string; by?: string | null; name: string; trait: string; type: string; love: string; about: string };
export type WelcomeStep = "arrives" | "speaks" | "answered";
export type Welcome = { guest: Guest; step: WelcomeStep; again?: boolean };
export type SaidLine = { n: number; who: string | null; line: string };
export type ReaderInStory = { name: string; about: string; by: string | null; wallet: string; lines: number; playing: boolean; arriving?: boolean };

export type Guests = {
  announce: () => void;
  turn: (chapter: number) => Welcome | null;
  playing: (chapter: number) => { guest: Guest }[];
  staying: (wallet: string) => object | null;
  wrote: (line: SaidLine) => void;
  passed: () => void;
  noteLine: (wallet: string, line: SaidLine) => void;
  saidOf: (wallet: string) => number;
  listing: () => ReaderInStory[];
  toJSON: () => unknown;
};

export type NotedAsk = { type: "asked"; id: string; wallet: string; to: string; text: string } | { type: "answered"; id: string; wallet: string; n: number; line: string };
export type Profiles = { guests: Guests; info: () => Record<string, unknown>; noteAsk: (entry: NotedAsk) => void };
export type Picks = { addLine(entry: object, hash: string | null): void; info: () => Record<string, unknown>; toJSON: () => unknown };
