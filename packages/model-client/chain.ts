// Neuron LLM client library: drive the neuron_llm program from Node.js.
//
//   loadInfo(maxSeq, model)     converted model + layout + vocabulary (from the neuron-llm CLI);
//                               model is a name in MODELS (stories260K by default)
//   Tokenizer                   llama2.c's BPE encoder, and llama2.c-style decoding
//   startLocalNode(opts)        a throwaway neuron-node with the program at genesis
//   Llm                         upload/finalize a model, start sessions, send Step batches, read state
//
// Works against the local rollup (sol_infer build) and Solana (bytecode build) alike:
// the program's instructions and accounts are the same.

import { ComputeBudgetProgram, Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import type { AccountMeta, Commitment, SignatureStatus, Signer } from "@solana/web3.js";
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TransactionBuilder } from "../lane-client/sender.ts";
import { Tokenizer } from "../lane-client/tokenizer.ts";
import * as pq from "./pq.ts";

export { Tokenizer };

export const REPO = path.resolve(import.meta.dirname, "../..");
export const CHAIN = path.join(REPO, "apps/chain");
export const CLI = path.join(REPO, "packages/model/target/release/neuron-llm");
const NODE_BIN = process.env.NEURON_NODE_BIN || path.join(CHAIN, "target/release/neuron-node");

export const MODEL_HEADER = 96;
export const PART_HEADER = 48;
export const SESSION_PREFIX = 32;
const CHUNK = 960; // keeps every upload transaction under Solana's 1,232-byte packet limit
const STEP_CU = 1_400_000;
// SealModel's work for a model in parts (apps/chain/programs/neuron_llm): 1 MiB hash chunks, then
// vocabulary checks of 8,192 offsets. Two units fit in one transaction.
const SEAL_CHUNK = 1 << 20;
const SEAL_VOCAB_BATCH = 8192;
const SEAL_UNITS_PER_TX = 2;
// A vocabulary this big needs the 256 KB heap (ComputeBudget RequestHeapFrame) in Step.
const BIG_VOCAB = 4096;

// The models the CLI can convert: checkpoint and tokenizer in packages/model/weights (packages/model/scripts/fetch.sh).
export type ConvertedModel = { name: string; blob: string; blob_len: number; sha256: string; parts: number[]; fingerprint: string; max_seq: number; tokens_offset: number; bos: number; vocab: number[][] };
export type SmallModel = ConvertedModel & { session_len: number; prompt: number[]; tok_pieces: number[][]; tok_scores: number[] };
export type LlmModel = Partial<Pick<ConvertedModel, "parts" | "sha256" | "fingerprint" | "tokens_offset" | "vocab">>;

export type NodeStorage = { snapshot_every_slots: number; snapshots_keep: number; archive_max_bytes: number };
export type NodeSettlement = { solana_rpc_url: string; chain_id: number; sequencer_keypair: string; every_blocks: number };
export type NodeOperators = { keys: string[]; writeHere?: boolean; inviteKey?: string | null; gateKey?: string | null; site?: string | null; keepPayer?: boolean };
export type NodeLane = { gpu?: boolean; authority?: string | null; from?: number | null; maxPositions?: number | null; oldest?: string | null; models?: string[] | null; biggerModels?: { from: number | null } | null; operators?: NodeOperators | null };
export type NodeOptions = {
  work: string;
  programSo: string;
  blockTimeMs?: number;
  rpcPort?: number | null;
  corsOrigins?: string[];
  txHistorySlots?: number | null;
  models?: { path: string; address?: string | PublicKey }[];
  keep?: boolean;
  storage?: NodeStorage | null;
  settlement?: NodeSettlement | null;
  postQuantumKeys?: boolean;
  bigModels?: boolean;
  wideModels?: boolean;
  lane?: NodeLane | true | null;
};
type Upgrades = { post_quantum_keys?: number; big_models?: number; wide_models?: number; model_lane?: number };
export type NodeGenesis = { version?: number; genesis_blockhash: string; genesis_state_root: string; genesis_time: number; upgrades?: Upgrades; programs?: { sha256: string }[]; models?: { sha256: string }[] };
export type LocalNode = {
  readonly url: string;
  readonly connection: Connection;
  readonly payer: Keypair;
  readonly program: PublicKey;
  readonly models: PublicKey[];
  readonly genesis: NodeGenesis;
  readonly fresh: boolean;
  readonly reason: string | null;
  readonly postQuantumFrom: number | null;
  readonly laneFrom: number | null;
  readonly done: Promise<void>;
  stop(): void;
  isRunning(): boolean;
};
type ChainMeta = { program: string; models: string[]; created: string };

export type LlmOptions = { concurrency?: number; sendsPerSecond?: number; pollMs?: number; priorityMicroLamports?: number; maxTxBytes?: number; stepPayer?: Keypair; pq?: Map<string, pq.PqKey> };
export type SendOptions = { resendMs?: number; timeoutMs?: number; onProgress?: (landed: number, all: number) => void };
export type SmallSampling = { greedy?: boolean; temp?: number; minP?: number; seed?: bigint | number };
type OnWritten = (written: number, all: number) => void;
type UploadOptions = { onProgress?: OnWritten | undefined; onCreated?: ((model: PublicKey, parts?: PublicKey[]) => void) | undefined; resume?: PublicKey | string | undefined };
export type UploadedModel = { model: PublicKey; parts?: PublicKey[]; hash: string; writes: number; lamports: number };
export type SmallSession = { pos: number; layer: number; nPrompt: number; done: number; tokens: number[] };
type StreamOptions = { perBlock?: number; onText?: (text: string, tokens: number[]) => void; shouldStop?: (text: string) => boolean; pollMs?: number; timeoutMs?: number };
export type Streamed = { text: string; tokens: number; sent: number; slots: [first: number, last: number]; ms: number; done: number };

export const MODELS: Readonly<Record<string, { ckpt: string; tok: string }>> = {
  stories260K: { ckpt: "stories260K.bin", tok: "tok512.bin" },
  stories15M: { ckpt: "stories15M.bin", tok: "tokenizer.bin" },
  // The spend judge (packages/model/judge): our own model, kept in the repo rather than downloaded.
  judge: { ckpt: "judge/model/judge.bin", tok: "judge/model/judge-tok.bin" },
};
// Session header fields (offsets into the session body, after the 32-byte authority).
const H = { pos: 8, layer: 12, nTokens: 16, nPrompt: 20, done: 24 };

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const u16 = (v: number): Buffer => {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(v);
  return b;
};
const u32 = (v: number): Buffer => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(v >>> 0);
  return b;
};
const u64 = (v: bigint | number): Buffer => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(v));
  return b;
};

/** Solana's compact-u16 length prefix ("shortvec"). */
function shortvec(n: number): Buffer {
  const out: number[] = [];
  for (;;) {
    const b = n & 0x7f;
    n >>= 7;
    if (!n) {
      out.push(b);
      return Buffer.from(out);
    }
    out.push(b | 0x80);
  }
}

const ED25519_PKCS8 = Buffer.from("302e020100300506032b657004220420", "hex");

/**
 * A legacy transaction with one instruction, signed by `payer` alone, encoded by hand.
 * web3.js caps a transaction at Solana's 1,232-byte packet, but the Neuron rollup admits up to
 * 64 KiB, so a model upload can use far fewer, bigger writes there. The payer is the fee
 * payer (writable signer); every other account is a non-signer.
 */
function rawTransaction(payer: Signer, programId: PublicKey, keys: AccountMeta[], data: Buffer, blockhash: string): Buffer {
  const payerKey = payer.publicKey.toBase58();
  const writable: string[] = [];
  const readonly: string[] = [];
  for (const k of keys) {
    const b = k.pubkey.toBase58();
    if (b === payerKey) continue;
    if (k.isSigner) throw new Error("rawTransaction: only the payer may sign");
    const list = k.isWritable ? writable : readonly;
    if (!list.includes(b)) list.push(b);
  }
  const prog = programId.toBase58();
  const ro = [...readonly, prog].filter((b, i, a) => !writable.includes(b) && a.indexOf(b) === i);
  const order = [payerKey, ...writable, ...ro];
  const at = (b: string): number => order.indexOf(b);
  const ix = Buffer.concat([
    Buffer.from([at(prog)]),
    shortvec(keys.length),
    Buffer.from(keys.map((k) => at(k.pubkey.toBase58()))),
    shortvec(data.length),
    data,
  ]);
  const message = Buffer.concat([
    Buffer.from([1, 0, ro.length]), // 1 signature; no read-only signers; read-only non-signers
    shortvec(order.length),
    ...order.map((b) => new PublicKey(b).toBuffer()),
    new PublicKey(blockhash).toBuffer(), // a blockhash is 32 bytes in base58, like a key
    shortvec(1),
    ix,
  ]);
  const key = crypto.createPrivateKey({ key: Buffer.concat([ED25519_PKCS8, Buffer.from(payer.secretKey.subarray(0, 32))]), format: "der", type: "pkcs8" });
  return Buffer.concat([shortvec(1), crypto.sign(null, message, key), message]);
}

export function loadInfo(maxSeq = 256, model = "stories260K"): SmallModel {
  if (!fs.existsSync(CLI)) throw new Error(`${CLI} not found: cargo build --release --manifest-path packages/model/Cargo.toml`);
  const m = MODELS[model];
  if (!m) throw new Error(`unknown model ${model}; one of ${Object.keys(MODELS).join(", ")}`);
  const args = ["client-info", "--steps", String(maxSeq), "--prompt", "", "--ckpt", m.ckpt, "--tok", m.tok];
  return JSON.parse(execFileSync(CLI, args, { maxBuffer: 256 << 20 }).toString());
}

function servedAt(logFile: string, from: number): string | null {
  const text = fs.readFileSync(logFile).subarray(from).toString();
  const found = /JSON-RPC on (http:\/\/\S+)/.exec(text);
  return found ? found[1]! : null;
}

function writeKeypair(file: string, kp: Keypair): string {
  fs.writeFileSync(file, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600 });
  return file;
}

// Signal handlers are hooked once per process (see startLocalNode).
let signalsHooked = false;

function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash("sha256");
    fs.createReadStream(file)
      .on("data", (d) => h.update(d))
      .on("end", () => resolve(h.digest("hex")))
      .on("error", reject);
  });
}

function loadKeypairFile(file: string): Keypair {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(file, "utf8"))));
}

/** Why the chain in `work` can't carry on with `programSo` and `models`, or null if it can. */
async function chainMismatch(work: string, programSo: string, models: { path: string }[], bigModels: boolean, wideModels = false): Promise<string | null> {
  const genesis: NodeGenesis = JSON.parse(fs.readFileSync(path.join(work, "data", "genesis.json"), "utf8"));
  // Only a new chain can have room for big models (the node refuses to add it to one that exists).
  if (bigModels && (genesis.upgrades || {}).big_models == null) return "the chain has no room for big models";
  if (wideModels && (genesis.upgrades || {}).wide_models == null) return "the chain has no room for wide models";
  if (!genesis.programs || genesis.programs.length !== 1 || genesis.programs[0]!.sha256 !== (await sha256File(programSo))) return "the LLM program changed";
  const placed = genesis.models || [];
  if (placed.length !== models.length) return "the models changed";
  for (let i = 0; i < models.length; i++) {
    if (placed[i]!.sha256 !== (await sha256File(models[i]!.path))) return "the model changed";
  }
  return null;
}

/**
 * A neuron-node in `work` with `programSo` at genesis, a funded payer, and `models` (each
 * `{ path, address? }`) placed in its first block, already locked.
 *
 * By default it's a throwaway: `work` is wiped and new keys are made every time. With `keep`,
 * the chain in `work` carries on across restarts, with the same keys, program and model
 * addresses (`work/chain.json`). A new one is made only when there's none yet, or when
 * `programSo` or a model differs from what the chain was made with. With `settlement` set no
 * chain is ever made or deleted here: that's an error, since a new one needs registering on Solana.
 *
 * `storage` and `settlement` become the node's `[storage]` (snapshots, a bounded block log)
 * and `[settlement]` (checkpoints posted to Solana) sections, as given. Without `settlement`
 * the node runs `--no-settlement`.
 *
 * `bigModels` makes a new chain one with room for big models (`[upgrades] big_models`): a
 * model with a layer over 10 MiB can be placed at genesis, and a Step may use more compute and
 * load more. Only a new chain can have it, so a kept chain without it is made again.
 * `wideModels` (with `bigModels`) adds room for wide models (`[upgrades] wide_models`): models
 * of Qwen3's shape, whose classifier runs a piece at a time.
 *
 * `lane` asks the node for the model lane (`[upgrades] model_lane`, apps/chain/README.md):
 * conversations whose answers the node's engine writes into blocks (lane.ts). A new chain has
 * it from genesis, and a kept chain takes it on from its next block and keeps it for good,
 * whatever later runs ask for (the Step path goes on working beside it). `{ gpu: true }` runs
 * the engine on the graphics card (a neuron-node built with `--features gpu`), and
 * `{ authority }` (an address) names the key that may add models to the running chain and
 * `{ maxPositions }` how many words (read plus written) one block's answers may hold, which no
 * model's context can be longer than (the node's default: 4,096). Both are read once, when the
 * lane starts. `{ biggerModels: { from } }` has the chain take the files of bigger models
 * (`[upgrades] bigger_models`): a new chain from genesis, a kept one from the slot `from` (its
 * next block when null), which is then part of it for good. `{ operators: { keys, writeHere, inviteKey } }` has the node give requests to the machines
 * that hold those keys (addresses; `[lane.outside]`), `inviteKey` names the key that
 * changes that list on the running node (`neuron-node invite`), and with `writeHere: false`
 * write none itself; it is read at each start. With `keepPayer: true` the payer's own
 * conversations (the story's) stay on this node's cards and never go to a machine, while every
 * other conversation goes to a machine that hosts its model first. `laneFrom` in the result is the slot the lane
 * starts at (null: this chain has none), and the chain has reached it when this returns.
 *
 * `postQuantumKeys` asks the node for post-quantum keys (`[upgrades]`): a new chain has them
 * from genesis, and a kept chain takes them on from its next block and keeps them for good,
 * whatever later runs ask for. `postQuantumFrom` in the result is the slot they start at
 * (null: this chain has none).
 *
 * Returns the RPC url and connection, the payer, the program, the models' addresses, whether
 * the chain is new (`fresh`, and why), and `stop()` / `done` to shut the node down: it saves a
 * snapshot on the way out (with `storage`), so wait for `done`.
 */
export async function startLocalNode({ work, programSo, blockTimeMs = 400, rpcPort = null, corsOrigins = [], txHistorySlots = null, models = [], keep = false, storage = null, settlement = null, postQuantumKeys = false, bigModels = false, wideModels = false, lane: laneAsked = null }: NodeOptions): Promise<LocalNode> {
  const lane = laneAsked as NodeLane | null;
  for (const [f, how] of [
    [NODE_BIN, "(cd apps/chain && cargo build --release -p neuron-node)"],
    [programSo, "npm run model:build-programs"],
  ] as const) {
    if (!fs.existsSync(f)) throw new Error(`${f} not found: ${how}`);
  }
  const metaFile = path.join(work, "chain.json");
  let meta: ChainMeta | null = null;
  let reason = keep ? "chain.json or data/genesis.json is missing" : "a new chain each run";
  if (keep && fs.existsSync(metaFile) && fs.existsSync(path.join(work, "data", "genesis.json"))) {
    const mismatch = await chainMismatch(work, programSo, models, bigModels, wideModels);
    if (!mismatch) meta = JSON.parse(fs.readFileSync(metaFile, "utf8"));
    else reason = mismatch;
  }
  if (!meta) {
    if (settlement) throw new Error(`the chain in ${work} can't carry on: ${reason}. It reports to Solana, so a new chain needs registering there (see apps/api/deploy/README.md); not starting one here`);
    fs.rmSync(work, { recursive: true, force: true });
    fs.mkdirSync(work, { recursive: true });
    writeKeypair(path.join(work, "payer.json"), Keypair.generate());
    writeKeypair(path.join(work, "faucet.json"), Keypair.generate());
    meta = {
      program: Keypair.generate().publicKey.toBase58(),
      models: models.map((m) => (m.address ? new PublicKey(m.address) : Keypair.generate().publicKey).toBase58()),
      created: new Date().toISOString(),
    };
    if (keep) fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2));
  }
  const fresh = !fs.existsSync(path.join(work, "data", "genesis.json"));
  const payer = loadKeypairFile(path.join(work, "payer.json"));
  const program = new PublicKey(meta.program);
  const modelAddresses = meta.models.map((a) => new PublicKey(a));
  const config = {
    data_dir: path.join(work, "data"),
    rpc_addr: `127.0.0.1:${rpcPort || 0}`,
    block_time_ms: blockTimeMs,
    rpc_cors_origins: corsOrigins,
    // Long-running drivers keep only recent transactions in memory (the block log keeps all).
    ...(txHistorySlots ? { tx_history_slots: txHistorySlots } : {}),
    ...(storage ? { storage } : {}),
    ...(settlement ? { settlement } : {}),
    // Only when asked for: a neuron-node from before upgrades doesn't know the section.
    ...(postQuantumKeys || bigModels || lane ? { upgrades: { ...(postQuantumKeys ? { post_quantum_keys: true } : {}), ...(bigModels ? { big_models: true } : {}), ...(wideModels ? { wide_models: true } : {}), ...laneUpgrade(lane) } } : {}),
    ...(lane && (lane.gpu || lane.operators || lane.oldest || lane.models) ? { lane: { ...(lane.gpu ? { gpu: true } : {}), ...(lane.oldest ? { oldest: lane.oldest } : {}), ...(lane.models ? { models: lane.models } : {}), ...(lane.operators ? { outside: { keys: lane.operators.keys, write_here: lane.operators.writeHere !== false, ...(lane.operators.inviteKey ? { invite_key: lane.operators.inviteKey } : {}), ...(lane.operators.gateKey ? { gate_key: lane.operators.gateKey } : {}), ...(lane.operators.site ? { site: lane.operators.site } : {}), ...(lane.operators.keepPayer ? { keep_owners: [payer.publicKey.toBase58()] } : {}) } } : {}) } } : {}),
    genesis: {
      ...(lane && (lane.authority || lane.maxPositions) ? { lane: { ...(lane.authority ? { authority: new PublicKey(lane.authority).toBase58() } : {}), ...(lane.maxPositions ? { max_positions: lane.maxPositions } : {}) } } : {}),
      accounts: [
        { keypair: path.join(work, "payer.json"), lamports: 100_000 * LAMPORTS_PER_SOL },
        { keypair: path.join(work, "faucet.json"), lamports: 1000 * LAMPORTS_PER_SOL },
      ],
      programs: [{ program_id: program.toBase58(), path: programSo }],
      faucet_keypair: path.join(work, "faucet.json"),
      models: models.map((m, i) => ({ path: m.path, address: modelAddresses[i]!.toBase58(), program_id: program.toBase58(), authority: payer.publicKey.toBase58() })),
    },
  };
  const configPath = path.join(work, "config.json");
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  // A kept chain's log keeps the last run's too (appended), so a restart's story is readable.
  const logFile = path.join(work, "node.log");
  const logFrom = keep && fs.existsSync(logFile) ? fs.statSync(logFile).size : 0;
  const log = fs.openSync(logFile, keep ? "a" : "w");
  const args = ["--config", configPath, ...(settlement ? [] : ["--no-settlement"])];
  const node = spawn(NODE_BIN, args, { stdio: ["ignore", log, log], env: { ...process.env, RUST_LOG: "info" } });
  let exited = false;
  let markExited!: () => void;
  const done = new Promise<void>((resolve) => (markExited = resolve));
  const stop = () => {
    if (!exited) node.kill("SIGINT");
  };
  const markGone = () => {
    exited = true;
    process.removeListener("exit", stop);
    markExited();
  };
  node.on("exit", markGone);
  // A program that can't be started (missing, or not one this system runs) never exits: it
  // fails here, and without a handler that failure would end the whole driver.
  let startError: Error | null = null;
  node.on("error", (e) => {
    if (node.pid !== undefined) return;
    startError = e;
    markGone();
  });
  const gone = () => new Error(startError ? `neuron-node could not be started: ${startError.message}` : `neuron-node exited; see ${logFile}`);
  process.on("exit", stop);
  // Ctrl-C or a kill stops the node too (exit handlers only run on a normal exit). Hooked
  // once per process, so drivers that restart their node don't pile up listeners, and not for
  // a signal the driver already handles (it exits itself, after its own work).
  if (!signalsHooked) {
    signalsHooked = true;
    if (!process.listenerCount("SIGINT")) process.once("SIGINT", () => process.exit(130));
    if (!process.listenerCount("SIGTERM")) process.once("SIGTERM", () => process.exit(143));
  }
  // A kept chain may restore a snapshot and re-execute the blocks after it first: give it time.
  // A new one reads and hashes its models before its first block: a minute more per GB of them
  // (22 s measured for 1.7 GB).
  const modelBytes = models.reduce((a, m) => a + fs.statSync(m.path).size, 0);
  const limit = keep ? 6000 : 150 + Math.ceil((modelBytes / 2 ** 30) * 600);
  const up = async () => {
    let connection: Connection | null = null;
    for (let i = 0; ; i++) {
      if (exited) throw gone();
      const url: string | null = connection ? null : servedAt(logFile, logFrom);
      if (url) connection = new Connection(url, "confirmed");
      try {
        if (connection && (await connection.getSlot()) >= 1) break;
      } catch (_) {}
      if (i > limit) throw new Error("neuron-node did not start");
      await sleep(100);
    }
    // Read once the node is up: it has written an upgrade's first slot there by now.
    const genesis: NodeGenesis = JSON.parse(fs.readFileSync(path.join(work, "data", "genesis.json"), "utf8"));
    const from = genesis.upgrades ? genesis.upgrades.post_quantum_keys : null;
    const postQuantumFrom = from === undefined ? null : from;
    const laneFrom = genesis.upgrades && genesis.upgrades.model_lane !== undefined ? genesis.upgrades.model_lane : null;
    // A chain that has just taken the lane on has it from its next block (an empty one comes
    // within seconds): its program isn't there before.
    while (lane && (await connection.getSlot("processed")) < laneFrom!) {
      if (exited) throw gone();
      await sleep(50);
    }
    return { url: connection.rpcEndpoint, connection, genesis, postQuantumFrom, laneFrom };
  };
  const started = await up().catch(async (e) => {
    if (node.kill("SIGKILL")) await done;
    throw e;
  });
  // `done` resolves once the node process has exited (after `stop()`, or a crash).
  return { ...started, payer, program, models: modelAddresses, fresh, reason: fresh ? reason : null, stop, done, isRunning: () => !exited };
}

export function laneSlot(raw: string | null | undefined): number | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const slot = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(slot) || slot < 1) throw new Error(`LANE_FROM_SLOT is the block the lane starts at, a whole number of 1 or more, not ${raw}`);
  return slot;
}

type LaneUpgrade = { model_lane?: true; model_lane_from?: number; bigger_models?: true; bigger_models_from?: number };

export function laneUpgrade(lane: NodeLane | null): LaneUpgrade {
  if (!lane) return {};
  const bigger = lane.biggerModels;
  return { model_lane: true, ...(lane.from != null ? { model_lane_from: lane.from } : {}), ...(bigger ? { bigger_models: true, ...(bigger.from != null ? { bigger_models_from: bigger.from } : {}) } : {}) };
}

/** What an RPC node answered when it wouldn't take a transaction, on one line. */
function sendError(e: unknown): string {
  const thrown = e as { transactionMessage?: string; message?: string } | null | undefined;
  const text = (thrown && (thrown.transactionMessage || thrown.message)) || String(e);
  return String(text).replace(/\s+/g, " ").replace(/\s*Catch the `SendTransactionError`.*$/, "").trim();
}

export class Llm {
  readonly connection: Connection;
  readonly payer: Keypair;
  readonly program: PublicKey;
  readonly info: LlmModel;
  readonly concurrency: number;
  readonly sendsPerSecond: number;
  readonly pollMs: number;
  readonly priorityMicroLamports: number;
  nonce: number;
  readonly parts: Map<string, PublicKey[]>;
  readonly maxTxBytes: number;
  readonly chunk: number;
  stepPayer: Keypair;
  readonly pq: Map<string, pq.PqKey>;

  /**
   * @param connection web3 Connection
   * @param payer Keypair paying fees and rent (and the session/model authority)
   * @param program PublicKey of the neuron_llm program
   * @param opts.concurrency parallel sends (public RPCs rate-limit; the local node doesn't)
   * @param opts.maxTxBytes the largest transaction the network admits: 1,232 on Solana (the
   *   default), 64 KiB on the Neuron rollup, where model uploads then use ~60 KB writes
   */
  constructor(connection: Connection, payer: Keypair, program: PublicKey | string, info: LlmModel, opts: LlmOptions = {}) {
    this.connection = connection;
    this.payer = payer;
    this.program = new PublicKey(program);
    this.info = info;
    this.concurrency = opts.concurrency || 64;
    // Public RPCs rate-limit (HTTP 429): cap sends per second and poll statuses gently.
    this.sendsPerSecond = opts.sendsPerSecond || 0;
    this.pollMs = opts.pollMs || 500;
    this.priorityMicroLamports = opts.priorityMicroLamports || 0;
    this.nonce = Math.floor(Math.random() * 1e9);
    // model address -> its part accounts (parts 1..), for models bigger than one account.
    this.parts = new Map();
    // Bytes of model per write: packet-sized on Solana, ~60 KB where big transactions are
    // admitted (encoded by rawTransaction, leaving room for keys and the signature).
    this.maxTxBytes = opts.maxTxBytes || 1232;
    this.chunk = this.maxTxBytes > 1232 ? Math.min(this.maxTxBytes - 1024, 60 * 1024) : CHUNK;
    // Who pays for Steps. A Step needs no authority: anyone can run one, and the model's
    // answer is the same whoever does. So a key that controls nothing can pay for them, and
    // the payer (the sessions' authority) signs only the few transactions that need it.
    this.stepPayer = opts.stepPayer || payer;
    // Post-quantum keys by signer (base58 -> pq.PqKey). A signer in here attests every
    // transaction it signs; `requirePq` adds to it. Empty where the chain has no such keys.
    this.pq = opts.pq || new Map();
  }

  /**
   * Registers `key` (a pq.PqKey) as `owner`'s post-quantum key and requires it, so the chain
   * admits nothing `owner` signs without that key's signature too. From here on `build`
   * attests for `owner`. Carries on where an earlier run stopped; refuses an owner that has
   * a different key registered. The payer funds the record.
   */
  async requirePq(owner: Keypair, key: pq.PqKey): Promise<void> {
    const record = await pq.readRecord(this.connection, owner.publicKey);
    if (record && !record.keyHash.equals(key.keyHash)) throw new Error(`${owner.publicKey.toBase58()} has a different post-quantum key registered`);
    this.pq.set(owner.publicKey.toBase58(), key);
    if (!record) {
      // `build` adds the attestation by the new key: the proof that the owner holds it.
      const ixs = await pq.registerIxs(this.connection, this.payer.publicKey, owner.publicKey, key);
      await this.sendAll([() => [ixs, [owner]]], "register a post-quantum key", { resendMs: 30_000 });
    }
    if (!record || !record.required) {
      // The chain checks an attestation against the record as it was when the block started,
      // so this lands in a later block than the registration (sendAll waited for that one).
      const ix = await pq.setRequiredIx(owner.publicKey, true, key);
      await this.sendAll([() => [[ix], [owner]]], "require a post-quantum key", { resendMs: 30_000 });
    }
  }

  /**
   * Tops the Step payer up from the payer when it runs low; returns the lamports moved. Does
   * nothing when the payer pays for Steps itself. A transfer that lands late can land twice
   * (sendAll re-sends), which only leaves the Step payer with more to spend on fees.
   */
  async fundStepPayer({ min = 100 * LAMPORTS_PER_SOL, topUp = 1000 * LAMPORTS_PER_SOL }: { min?: number; topUp?: number } = {}): Promise<number> {
    if (this.stepPayer.publicKey.equals(this.payer.publicKey)) return 0;
    if ((await this.connection.getBalance(this.stepPayer.publicKey, "processed")) >= min) return 0;
    const ix = SystemProgram.transfer({ fromPubkey: this.payer.publicKey, toPubkey: this.stepPayer.publicKey, lamports: topUp });
    await this.sendAll([() => [[ix]]], "fund the Step payer", { resendMs: 30_000 });
    return topUp;
  }

  /** The part accounts a Step on `model` must pass, read-only and in order. */
  partKeys(model: PublicKey | string): AccountMeta[] {
    return (this.parts.get(new PublicKey(model).toBase58()) || []).map((pubkey) => ({ pubkey, isSigner: false, isWritable: false }));
  }

  ix(tag: number, body: Buffer, keys: AccountMeta[]): TransactionInstruction {
    return new TransactionInstruction({ programId: this.program, keys, data: Buffer.concat([Buffer.from([tag]), body]) });
  }

  /**
   * A signed transaction of `ixs`, paid for by `feePayer` (the payer unless given); send what
   * its `serialize()` returns. Every signer with a post-quantum key attests, in an instruction
   * after `ixs`.
   */
  build(ixs: TransactionInstruction[], signers: Signer[], blockhash: string, feePayer: Signer = this.payer): { serialize(): Buffer } {
    const tx = new Transaction({ feePayer: feePayer.publicKey, recentBlockhash: blockhash });
    if (this.priorityMicroLamports) tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: this.priorityMicroLamports }));
    tx.add(...ixs);
    // The fee payer, then every other signer, each once.
    const all = [feePayer];
    for (const s of signers) if (!all.some((a) => a.publicKey.equals(s.publicKey))) all.push(s);
    const attesting = all.filter((s) => this.pq.has(s.publicKey.toBase58()));
    if (!attesting.length) {
      // web3.js writes nothing over Solana's 1,232 bytes. Where the network admits more, a
      // transaction that may be over (counted as if no two instructions shared an account)
      // is measured and, if it is, written here (a session that starts with 24 cache parts
      // is a few bytes over).
      if (this.maxTxBytes > 1232) {
        const most = 1 + 64 * all.length + 3 + 3 + 32 + 3 + tx.instructions.reduce((a, i) => a + 33 * (i.keys.length + 1) + 8 + i.data.length, 32);
        if (most > 1232) {
          const layout = pq.layout(tx);
          // As web3.js does when it signs: a signer the message doesn't name is a mistake.
          const named = layout.accountKeys.slice(0, layout.header.numRequiredSignatures);
          for (const s of all) if (!named.some((k) => k.equals(s.publicKey))) throw new Error(`unknown signer: ${s.publicKey.toBase58()}`);
          const wire = pq.signedWire(tx, all, layout);
          if (wire.length > this.maxTxBytes) throw new Error(`a transaction of ${wire.length} bytes is more than the network takes (${this.maxTxBytes})`);
          if (wire.length > 1232) return { serialize: () => wire };
        }
      }
      tx.sign(...all);
      return tx;
    }
    for (const s of attesting) tx.add(pq.attestIx(s.publicKey, this.pq.get(s.publicKey.toBase58())!));
    const layout = pq.layout(tx);
    // As web3.js does when it signs: a signer the message doesn't name is a mistake, not
    // something to leave out quietly.
    const named = layout.accountKeys.slice(0, layout.header.numRequiredSignatures);
    for (const s of all) if (!named.some((k) => k.equals(s.publicKey))) throw new Error(`unknown signer: ${s.publicKey.toBase58()}`);
    pq.attest(tx, this.pq, layout);
    // web3.js can't write a transaction this size (pq.ts).
    const wire = pq.signedWire(tx, all, layout);
    return { serialize: () => wire };
  }

  /**
   * Sends every transaction (each a function of a blockhash returning [ixs, signers]) and
   * waits until all land. Re-signs with a fresh blockhash and resends anything still missing
   * after `resendMs`, so it survives dropped transactions on public RPCs. Only use for
   * idempotent transactions (model writes are: same bytes at the same offset).
   *
   * A node that refuses a transaction for what it is (its signatures, a post-quantum
   * attestation it owes, its shape) would refuse it again however often it is re-signed, so
   * that stops here at once, with the node's reason. Anything else (a rate limit, a dropped
   * connection) is tried again, and if nothing lands in time the last error is reported.
   */
  async sendAll(builders: readonly TransactionBuilder[], what: string, { resendMs = 20_000, timeoutMs = 600_000, onProgress }: SendOptions = {}): Promise<string[]> {
    const done = new Set<number>();
    const deadline = Date.now() + timeoutMs;
    // index -> the signature it was last sent under. One that couldn't be sent again keeps
    // its earlier signature, which may still land.
    const sigs = new Map<number, string>();
    let lastError: string | null = null;
    while (done.size < builders.length) {
      if (Date.now() > deadline) throw new Error(`${what}: ${builders.length - done.size} transactions did not land` + (lastError ? ` (the last error sending: ${lastError})` : ""));
      const { blockhash } = await this.connection.getLatestBlockhash("confirmed");
      const todo = builders.map((_, i) => i).filter((i) => !done.has(i));
      for (let i = 0; i < todo.length; i += this.concurrency) {
        const batchStart = Date.now();
        await Promise.all(
          todo.slice(i, i + this.concurrency).map(async (k) => {
            const [ixs, signers] = builders[k]!(blockhash);
            const tx = this.build(ixs, signers || [], blockhash);
            try {
              sigs.set(k, await this.connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 2 }));
            } catch (e) {
              const reason = sendError(e);
              // This very message has landed, under another signature than the one made
              // here (a post-quantum signature is different each time it is made).
              if (/already landed with a post-quantum attestation/.test(reason)) return void done.add(k);
              if (/signature verification failure|invalid transaction/i.test(reason)) throw new Error(`${what}: the node refused the transaction: ${reason}`);
              // Rate limits and transient errors: it's retried on the next round.
              lastError = reason;
            }
          })
        );
        if (this.sendsPerSecond) {
          const want = (Math.min(this.concurrency, todo.length - i) / this.sendsPerSecond) * 1000;
          const wait = want - (Date.now() - batchStart);
          if (wait > 0) await sleep(wait);
        } else if (this.concurrency < 64) await sleep(250);
      }
      const until = Date.now() + resendMs;
      while (Date.now() < until && done.size < builders.length) {
        const entries = [...sigs].filter(([k]) => !done.has(k));
        for (let i = 0; i < entries.length; i += 200) {
          const chunk = entries.slice(i, i + 200);
          let value: (SignatureStatus | null)[] = [];
          try {
            // searchTransactionHistory: with slow sends, a signature can age out of the
            // recent-status cache (about a minute) before it is polled.
            ({ value } = await this.connection.getSignatureStatuses(chunk.map(([, s]) => s), { searchTransactionHistory: true }));
          } catch (_) {
            continue;
          }
          value.forEach((s, j) => {
            if (!s) return;
            if (s.err) throw new Error(`${what}: ${chunk[j]![1]} failed: ${JSON.stringify(s.err)}`);
            if (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized") done.add(chunk[j]![0]);
          });
        }
        if (onProgress) onProgress(done.size, builders.length);
        if (done.size < builders.length) await sleep(this.pollMs);
      }
    }
    return builders.map((_, i) => sigs.get(i)!);
  }

  /** A model's account and its authority. `claim`: for InitModel, which a new account signs. */
  modelKeys(model: PublicKey, claim = false): AccountMeta[] {
    return [
      { pubkey: model, isSigner: claim, isWritable: true },
      { pubkey: this.payer.publicKey, isSigner: true, isWritable: false },
    ];
  }

  /**
   * Creates the model account (reported through `onCreated` before any upload, so a caller can
   * remember it), uploads the blob and finalizes it. Pass `resume` (an existing model account
   * of this payer, still loading) to skip creating one: only chunks that differ from what's
   * already on chain are written, so an interrupted upload picks up where it stopped.
   */
  async uploadModel(blob: Buffer, { onProgress, onCreated, resume }: UploadOptions = {}): Promise<UploadedModel> {
    if ((this.info.parts || []).length > 1) {
      if (resume) throw new Error("resuming an upload in parts isn't supported");
      return this.uploadParts(blob, this.info.parts!, { onProgress, onCreated });
    }
    let model: PublicKey;
    let lamports = 0;
    let onChain: Buffer | null = null;
    if (resume) {
      model = new PublicKey(resume);
      const acct = await this.connection.getAccountInfo(model, "confirmed");
      if (!acct || !acct.owner.equals(this.program)) throw new Error(`${model.toBase58()} is not a model account of this program`);
      const d = acct.data;
      if (d.subarray(0, 4).toString("latin1") !== "NMDL") throw new Error(`${model.toBase58()} is not initialized`);
      if (d.readUInt32LE(8) !== blob.length) throw new Error(`${model.toBase58()} holds a ${d.readUInt32LE(8)}-byte blob, not ${blob.length}`);
      if (!d.subarray(16, 48).equals(this.payer.publicKey.toBuffer())) throw new Error(`${model.toBase58()} belongs to another authority`);
      lamports = acct.lamports;
      if (d.readUInt32LE(4) === 1) {
        const hash = d.subarray(48, 80).toString("hex");
        if (this.info.sha256 && hash !== this.info.sha256) throw new Error(`model hash ${hash} != ${this.info.sha256}`);
        return { model, hash, writes: 0, lamports };
      }
      onChain = d.subarray(MODEL_HEADER);
    } else {
      const kp = Keypair.generate();
      model = kp.publicKey;
      const space = MODEL_HEADER + blob.length;
      lamports = await this.connection.getMinimumBalanceForRentExemption(space);
      const create = SystemProgram.createAccount({ fromPubkey: this.payer.publicKey, newAccountPubkey: model, lamports, space, programId: this.program });
      // Made and claimed in one transaction, which the new account signs. Not idempotent (a
      // second create fails), so send once and confirm.
      await this.sendAll([() => [[create, this.ix(0, u32(blob.length), this.modelKeys(model, true))], [kp]]], "create model", { resendMs: 60_000 });
      if (onCreated) onCreated(model);
    }
    const keys = this.modelKeys(model);
    const writes = await this.writeMissing(model, blob, keys, onProgress);
    await this.sendAll([() => [[this.ix(2, Buffer.alloc(0), keys)]]], "finalize", { resendMs: 60_000 });
    const acct = await this.connection.getAccountInfo(model, "confirmed");
    const hash = acct!.data.subarray(48, 80).toString("hex");
    if (this.info.sha256 && hash !== this.info.sha256) throw new Error(`model hash ${hash} != ${this.info.sha256}`);
    return { model, hash, writes: writes + 1, lamports };
  }

  /**
   * Writes the chunks of `blob` that the model account doesn't hold yet, in rounds: read the
   * account, diff, send what's missing (paced, blockhash refreshed every 20 s), wait, repeat.
   * The account itself is the record of progress, so dropped transactions, rate limits and
   * restarts don't matter. Returns how many write transactions were sent.
   */
  async writeMissing(model: PublicKey, blob: Buffer, keys: AccountMeta[], onProgress?: OnWritten, { header = MODEL_HEADER, base = 0 }: { header?: number; base?: number } = {}): Promise<number> {
    const CHUNK = this.chunk;
    const total = Math.ceil(blob.length / CHUNK);
    let sent = 0;
    for (let round = 0; round < 60; round++) {
      const acct = await this.connection.getAccountInfo(model, "confirmed");
      const onChain = acct!.data.subarray(header);
      const missing: number[] = [];
      for (let off = 0; off < blob.length; off += CHUNK) {
        const chunk = blob.subarray(off, off + CHUNK);
        if (!onChain.subarray(off, off + chunk.length).equals(chunk)) missing.push(off);
      }
      if (onProgress) onProgress(total - missing.length, total);
      if (!missing.length) return sent;
      let { blockhash } = await this.connection.getLatestBlockhash("confirmed");
      let fetched = Date.now();
      for (let i = 0; i < missing.length; i += this.concurrency) {
        if (Date.now() - fetched > 20_000) {
          try {
            ({ blockhash } = await this.connection.getLatestBlockhash("confirmed"));
            fetched = Date.now();
          } catch (_) {}
        }
        const started = Date.now();
        await Promise.all(
          missing.slice(i, i + this.concurrency).map((off) => {
            const body = Buffer.concat([Buffer.from([1]), u32(base + off), blob.subarray(off, off + CHUNK)]);
            const wire = CHUNK > 960 && !this.pq.has(this.payer.publicKey.toBase58()) ? rawTransaction(this.payer, this.program, keys, body, blockhash) : this.build([new TransactionInstruction({ programId: this.program, keys, data: body })], [], blockhash).serialize();
            sent += 1;
            return this.connection.sendRawTransaction(wire, { skipPreflight: true, maxRetries: 3 }).catch(() => null);
          })
        );
        if (this.sendsPerSecond) {
          const wait = (Math.min(this.concurrency, missing.length - i) / this.sendsPerSecond) * 1000 - (Date.now() - started);
          if (wait > 0) await sleep(wait);
        }
      }
      await sleep(this.sendsPerSecond ? 10_000 : 1_500); // let the last ones land before diffing again
    }
    throw new Error("upload: chunks still missing after 60 rounds");
  }

  /**
   * A model bigger than one account (10 MiB), in `lens` consecutive parts: creates the model
   * account and one account per later part, initializes them in one transaction, uploads
   * each part, seals (hashing and checking in steps, two units per transaction) and
   * finalizes. The stored fingerprint must equal `info.fingerprint`.
   */
  async uploadParts(blob: Buffer, lens: number[], { onProgress, onCreated }: Omit<UploadOptions, "resume"> = {}): Promise<UploadedModel> {
    const n = lens.length;
    const modelKp = Keypair.generate();
    const partKps = lens.slice(1).map(() => Keypair.generate());
    const model = modelKp.publicKey;
    const partKeys = partKps.map((k) => k.publicKey);
    const spaces = [MODEL_HEADER + 32 * (n - 1) + lens[0]!, ...lens.slice(1).map((l) => PART_HEADER + l)];
    const rents = await Promise.all(spaces.map((space) => this.connection.getMinimumBalanceForRentExemption(space)));
    const creates = [modelKp, ...partKps].map((kp, i) =>
      SystemProgram.createAccount({ fromPubkey: this.payer.publicKey, newAccountPubkey: kp.publicKey, lamports: rents[i]!, space: spaces[i]!, programId: this.program })
    );
    const initKeys = [...this.modelKeys(model, true), ...partKeys.map((pubkey) => ({ pubkey, isSigner: true, isWritable: true }))];
    const init = this.ix(0, Buffer.concat([u32(blob.length), Buffer.from([n])]), initKeys);
    // Made and claimed in one transaction, which every new account signs. Not idempotent (a
    // second create fails), so send once and confirm.
    await this.sendAll([() => [[...creates, init], [modelKp, ...partKps]]], "create model", { resendMs: 60_000 });
    if (onCreated) onCreated(model, partKeys);

    // Each part's bytes; offsets are into the whole blob.
    let writes = 0;
    let start = 0;
    for (let i = 0; i < n; i++) {
      const acct = i === 0 ? model : partKeys[i - 1]!;
      const keys = i === 0 ? this.modelKeys(model) : [
        { pubkey: model, isSigner: false, isWritable: false },
        { pubkey: this.payer.publicKey, isSigner: true, isWritable: false },
        { pubkey: acct, isSigner: false, isWritable: true },
      ];
      const header = i === 0 ? MODEL_HEADER + 32 * (n - 1) : PART_HEADER;
      writes += await this.writeMissing(acct, blob.subarray(start, start + lens[i]!), keys, onProgress, { header, base: start });
      start += lens[i]!;
    }

    // Seal, reading progress from the model account: a resent transaction that lands twice
    // only does work that's left, so the account is the record.
    const sealKeys = [...this.modelKeys(model), ...partKeys.map((pubkey) => ({ pubkey, isSigner: false, isWritable: false }))];
    const units = Math.ceil(blob.length / SEAL_CHUNK) + Math.ceil((this.info.vocab!.length + 1) / SEAL_VOCAB_BATCH);
    const sealed = async () => (await this.connection.getAccountInfo(model, "confirmed"))!.data.readUInt32LE(80);
    for (let tries = 0; (await sealed()) < units; tries++) {
      if (tries > 4 * units) throw new Error("seal: no progress");
      await this.sendAll([() => [[ComputeBudgetProgram.setComputeUnitLimit({ units: STEP_CU }), this.ix(7, u16(SEAL_UNITS_PER_TX), sealKeys)]]], "seal", { resendMs: 30_000 });
      writes += 1;
    }
    await this.sendAll([() => [[ComputeBudgetProgram.setComputeUnitLimit({ units: STEP_CU }), this.ix(2, Buffer.alloc(0), sealKeys)]]], "finalize", { resendMs: 60_000 });
    const acct = await this.connection.getAccountInfo(model, "confirmed");
    if (acct!.data.readUInt32LE(4) !== 1) throw new Error("finalize: the model isn't locked");
    const hash = acct!.data.subarray(48, 80).toString("hex");
    if (this.info.fingerprint && hash !== this.info.fingerprint) throw new Error(`model fingerprint ${hash} != ${this.info.fingerprint}`);
    this.parts.set(model.toBase58(), partKeys);
    return { model, parts: partKeys, hash, writes: writes + 1, lamports: rents.reduce((a, b) => a + b, 0) };
  }

  startBody(maxSeq: number, prompt: number[], sampling: SmallSampling): Buffer {
    const temp = sampling.greedy ? 0 : Math.round((sampling.temp ?? 0.8) * 65536);
    const minP = sampling.greedy ? 0 : Math.round((sampling.minP ?? 0.1) * 65536);
    return Buffer.concat([u16(maxSeq), u32(temp), u32(minP), u64(sampling.seed ?? 1), ...prompt.map(u16)]);
  }

  /** A session, its model and its authority. `claim`: a new session's account signs its start. */
  startKeys(session: PublicKey, model: PublicKey, claim = false): AccountMeta[] {
    return [
      { pubkey: session, isSigner: claim, isWritable: true },
      { pubkey: model, isSigner: false, isWritable: false },
      { pubkey: this.payer.publicKey, isSigner: true, isWritable: false },
    ];
  }

  /** Creates a session account and starts it with `prompt` (token ids, BOS first), in one
   *  transaction: nobody else gets to start a session in the new account first. */
  async createSession(model: PublicKey, maxSeq: number, sessionLen: number, prompt: number[], sampling: SmallSampling): Promise<{ session: PublicKey; lamports: number }> {
    const session = Keypair.generate();
    const space = SESSION_PREFIX + sessionLen;
    const lamports = await this.connection.getMinimumBalanceForRentExemption(space);
    const create = SystemProgram.createAccount({ fromPubkey: this.payer.publicKey, newAccountPubkey: session.publicKey, lamports, space, programId: this.program });
    await this.sendAll([() => [[create, this.ix(3, this.startBody(maxSeq, prompt, sampling), this.startKeys(session.publicKey, model, true))], [session]]], "start session", { resendMs: 60_000 });
    return { session: session.publicKey, lamports };
  }

  /** Restarts an existing session (this payer must be its authority) with a new prompt.
   *  Returns the signature of the transaction that carried the prompt. */
  async restart(session: PublicKey, model: PublicKey, maxSeq: number, prompt: number[], sampling: SmallSampling): Promise<string> {
    const sig = (await this.sendAll([() => [[this.ix(3, this.startBody(maxSeq, prompt, sampling), this.startKeys(session, model))]]], "restart session", { resendMs: 30_000 }))[0]!;
    return sig;
  }

  /** Sends `n` Step transactions (distinct by nonce) without waiting; returns signatures. */
  async stepBatch(session: PublicKey, model: PublicKey, n: number, blockhash: string): Promise<(string | null)[]> {
    const keys = [
      { pubkey: session, isSigner: false, isWritable: true },
      { pubkey: model, isSigner: false, isWritable: false },
      ...this.partKeys(model),
    ];
    const budget = [ComputeBudgetProgram.setComputeUnitLimit({ units: STEP_CU })];
    if (this.info.vocab!.length > BIG_VOCAB) budget.push(ComputeBudgetProgram.requestHeapFrame({ bytes: 256 * 1024 }));
    const sends: Promise<string | null>[] = [];
    for (let i = 0; i < n; i++) {
      this.nonce += 1;
      const body = Buffer.concat([u16(0xffff), u32(0), u32(this.nonce)]);
      const tx = this.build([...budget, this.ix(4, body, keys)], [], blockhash, this.stepPayer);
      sends.push(this.connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 0 }).catch(() => null));
    }
    return Promise.all(sends);
  }

  /** Session state; `tokens` holds every token so far (prompt included). */
  async read(session: PublicKey, commitment: Commitment = "processed"): Promise<SmallSession> {
    const a = await this.connection.getAccountInfo(session, commitment);
    const body = a!.data.subarray(SESSION_PREFIX);
    const n = body.readUInt32LE(H.nTokens);
    const tokens: number[] = [];
    for (let i = 0; i < n; i++) tokens.push(body.readUInt16LE(this.info.tokens_offset! + 2 * i));
    return { pos: body.readUInt32LE(H.pos), layer: body.readUInt32LE(H.layer), nPrompt: body.readUInt32LE(H.nPrompt), done: body.readUInt32LE(H.done), tokens };
  }
}

/**
 * Drives a started session: on every new block, sends `perBlock` Step transactions (they
 * run back to back, each continuing where the last stopped) and reports new text as it
 * lands. Stops when the story ends, the session fills, or `shouldStop(text)` says so.
 */
export async function stream(llm: Llm, tok: Pick<Tokenizer, "piece">, session: PublicKey, model: PublicKey, { perBlock = 34, onText, shouldStop, pollMs = 40, timeoutMs = 300_000 }: StreamOptions = {}): Promise<Streamed> {
  const decoder = new TextDecoder("utf-8");
  let lastSlot = -1;
  let startSlot: number | null = null;
  let printed: number | null = null;
  let text = "";
  let sent = 0;
  let firstAt: number | null = null;
  const t0 = Date.now();
  let state: SmallSession;
  for (;;) {
    const slot = await llm.connection.getSlot("processed");
    if (slot !== lastSlot) {
      lastSlot = slot;
      if (startSlot === null) startSlot = slot;
      const { blockhash } = await llm.connection.getLatestBlockhash("processed");
      await llm.stepBatch(session, model, perBlock, blockhash);
      sent += perBlock;
    }
    state = await llm.read(session);
    if (printed === null) printed = state.nPrompt;
    let piece = "";
    const fresh: number[] = [];
    for (; printed < state.tokens.length; printed++) {
      const t = state.tokens[printed]!;
      fresh.push(t);
      piece += decoder.decode(tok.piece(state.tokens[printed - 1], t), { stream: true });
    }
    if (fresh.length) {
      if (firstAt === null) firstAt = Date.now();
      text += piece;
      if (onText) onText(piece, fresh);
    }
    if (state.done || (shouldStop && shouldStop(text))) break;
    if (Date.now() - t0 > timeoutMs) throw new Error("stream: timed out");
    await sleep(pollMs);
  }
  const tail = decoder.decode();
  if (tail) {
    text += tail;
    if (onText) onText(tail, []);
  }
  const endSlot = await llm.connection.getSlot("processed");
  // From the first token; if everything landed in one poll, from the first batch instead.
  const fromFirst = Date.now() - (firstAt || t0);
  return { text, tokens: printed - state.nPrompt, sent, slots: [startSlot!, endSlot], ms: fromFirst > 0 ? fromFirst : Date.now() - t0, done: state.done };
}

export function readKeypair(file: string): Keypair {
  const p = file.startsWith("~") ? path.join(os.homedir(), file.slice(1)) : file;
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));
}
