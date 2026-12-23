import type { Connection, Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";

export declare const REPO: string;
export declare const CHAIN: string;
export declare const MODELS: Readonly<Record<string, { ckpt: string; tok: string }>>;
export declare function laneSlot(raw: string | null | undefined): number | null;

export type ModelFile = { name: string; fingerprint: string; blob: string; blob_len: number; max_seq: number; bos: number; vocab: number[][]; parts: number[]; chat_first?: string | null; chat_reply?: string | null };
type FileOptions = { maxSeq?: number | null; blob?: string | null };
export declare function chatInfo(name: string, options?: FileOptions): ModelFile;
export declare function chatInfoLater(name: string, options?: FileOptions): Promise<ModelFile>;

export declare class Encoder {
  constructor(name: string);
  encode(text: string): Promise<number[]>;
  close(): void;
}

export declare class ChatModel {
  static at(info: ModelFile, program: PublicKey, address: PublicKey): Promise<ChatModel>;
  readonly program: PublicKey;
  readonly address: PublicKey;
  readonly parts: PublicKey[];
  readonly vocab: Uint8Array[];
}

export type NodeStorage = { snapshot_every_slots: number; snapshots_keep: number; archive_max_bytes: number };
export type NodeSettlement = { solana_rpc_url: string; chain_id: number; sequencer_keypair: string; every_blocks: number };
export type NodeLane = {
  gpu: boolean;
  authority: string | null;
  from: number | null;
  maxPositions: number | null;
  operators: { keys: string[]; writeHere: boolean; inviteKey: string | null; gateKey: string | null; keepPayer: boolean } | null;
};
export type NodeOptions = {
  work: string;
  programSo: string;
  corsOrigins: string[];
  txHistorySlots: number;
  blockTimeMs: number;
  models: { path: string }[];
  keep: boolean;
  storage: NodeStorage | null;
  settlement: NodeSettlement | null;
  postQuantumKeys: boolean;
  lane: NodeLane | null;
};
export type LocalNode = {
  readonly url: string;
  readonly connection: Connection;
  readonly payer: Keypair;
  readonly program: PublicKey;
  readonly models: PublicKey[];
  readonly genesis: { genesis_blockhash: string; genesis_state_root: string; genesis_time: number };
  readonly fresh: boolean;
  readonly reason: string | null;
  readonly postQuantumFrom: number | null;
  readonly laneFrom: number | null;
  readonly done: Promise<void>;
  stop(): void;
  isRunning(): boolean;
};
export declare function startLocalNode(options: NodeOptions): Promise<LocalNode>;

type LlmOptions = { maxTxBytes?: number; pollMs?: number | undefined; pq?: Map<string, pq.PqKey>; stepPayer?: Keypair };
export declare class Llm {
  constructor(connection: Connection, payer: Keypair, program: PublicKey, info: ModelFile, options?: LlmOptions);
  readonly connection: Connection;
  readonly payer: Keypair;
  stepPayer: Keypair;
  readonly info: ModelFile;
  readonly maxTxBytes: number;
  readonly pollMs: number;
  readonly pq: Map<string, pq.PqKey>;
  requirePq(owner: Keypair, key: pq.PqKey): Promise<void>;
  fundStepPayer(): Promise<void>;
  sendAll(builders: (() => [TransactionInstruction[], Keypair[]?])[], what: string, options?: { resendMs?: number }): Promise<unknown>;
}

type StepPayer = { fundStepPayer(): Promise<unknown> };
export type ModelOnChain = Pick<ChatModel, "address" | "parts" | "vocab">;
type FirstTurn = { prompt: number[]; maxNew: number; sampling: { temp: number; minP: number; repeat: number; repeatWindow: number; seed: number }; cosigners?: Keypair[] };
export declare class StorySession {
  static readonly onLane?: boolean;
  static create(llm: StepPayer, model: ModelOnChain, first: FirstTurn): Promise<StorySession>;
  static attach(llm: StepPayer, model: ModelOnChain, address: PublicKey): Promise<StorySession>;
  readonly session: PublicKey;
  readonly model: ModelOnChain;
  readonly kv: PublicKey[];
  readonly lastTx: string;
  restart(turn: FirstTurn): Promise<string>;
  append(tokens: number[], maxNew: number, cosigners?: Keypair[]): Promise<string>;
  rewind(tokens: number): Promise<unknown>;
  run(listener: { onTokens: (tokens: number[]) => void; onProgress?: (progress: { sent: number; writing: boolean }) => void; timeoutMs?: number }): Promise<{ tokens: number[]; nTokens: number; done: number; sent: number; ms: number; slots: [first: number, last: number] }>;
  read(): Promise<{ nPrompt: number; done: number; tokens: number[] }>;
  close(): Promise<unknown>;
  text(tokens: number[]): string;
}

export declare namespace pq {
  const PROGRAM_ID: PublicKey;
  class PqKey {
    static read(file: string): PqKey;
    static readOrCreate(file: string): PqKey;
    readonly keyHash: Buffer;
  }
  function load(): Promise<unknown>;
  function isActive(connection: Connection): Promise<boolean>;
  function readRecord(connection: Connection, owner: PublicKey): Promise<{ keyHash: Buffer; required: boolean } | null>;
  function createSecretFile(file: string, text: string): void;
  function readSecretFile(file: string): string;
}
