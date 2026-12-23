import fs from "node:fs";
import path from "node:path";
import { Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { PROGRAM_ID } from "../../../../packages/lane-client/lane.ts";
import { pq as realPq } from "../../../../packages/model-client/index.cjs";
import type { NodeOptions } from "../../../../packages/model-client/index.cjs";

type Key = { publicKey: PublicKey };
type Turn = { prompt: number[]; sampling: object; cosigners?: Key[] };
type Listener = { onTokens?: (tokens: number[]) => void; onProgress?: (progress: { sent: number; writing: boolean }) => void };
type LlmGiven = { maxTxBytes: number; pollMs?: number; pq?: Map<string, unknown>; stepPayer?: Key };
type Kept = { genesis: string; payer: number[]; program: string; model: string; slot: number; registered: Record<string, string>; sessions: Record<string, { tokens: number[]; nPrompt: number; done: number }> };

const { STAND_INS_TRACE = "", STAND_INS_BREAK = "", STAND_INS_NODE_URL = "http://127.0.0.1:9", STAND_INS_STOP_MS = "20", STAND_INS_ANSWER_MS = "0" } = process.env;
const trace = (step: string, ...given: unknown[]): void => fs.appendFileSync(STAND_INS_TRACE, `${JSON.stringify([step, ...given])}\n`);
const breakAt = (step: string): void => {
  if (STAND_INS_BREAK === step) throw new Error(`${step} was made to fail`);
};
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const bytesOf = (text: string): number[] => [...Buffer.from(text, "utf8")];
const address = (): string => Keypair.generate().publicKey.toBase58();

let kept: Kept;
let asked = 0;
let saveKept = (): void => {};

export const chatInfo = (name: string, options?: object) => {
  trace("read the model", name, options ?? null);
  breakAt("the model");
  return { name, bos: 1, fingerprint: "ab".repeat(16), blob_len: 9, max_seq: 100_000, blob: `/weights/${name}.nllm`, vocab: Array.from({ length: 256 }, (_, i) => [i]), parts: [1, 1] };
};
export class Encoder {
  constructor(name: string) {
    trace("open the tokenizer", name);
  }
  async encode(text: string): Promise<number[]> {
    return bytesOf(text);
  }
  close(): void {
    trace("close the tokenizer");
  }
}

function carriedOn(work: string, keep: boolean): boolean {
  const file = path.join(work, "stand-in.json");
  const isThere = keep && fs.existsSync(file);
  if (!isThere) fs.rmSync(work, { recursive: true, force: true });
  kept = isThere
    ? JSON.parse(fs.readFileSync(file, "utf8"))
    : { genesis: address(), payer: [...Keypair.generate().secretKey], program: address(), model: address(), slot: 10, registered: {}, sessions: {} };
  fs.mkdirSync(path.join(work, "data"), { recursive: true });
  saveKept = () => fs.writeFileSync(file, JSON.stringify(kept));
  saveKept();
  return isThere;
}

function laneRules({ authority, maxPositions }: { authority: string | null; maxPositions: number | null }): Buffer {
  const data = Buffer.alloc(64);
  data.write("NLRU");
  data.writeBigUInt64LE(100n, 8);
  data.writeBigUInt64LE(BigInt(maxPositions ?? 4096), 16);
  if (authority) new PublicKey(authority).toBuffer().copy(data, 32);
  return data;
}

export const startLocalNode = async ({ work, keep, postQuantumKeys, lane: laneAsked, ...options }: NodeOptions) => {
  trace("start the node", { work, keep, postQuantumKeys, lane: laneAsked, ...options, sequencerKey: options.settlement ? fs.readFileSync(options.settlement.sequencer_keypair, "utf8") : undefined });
  breakAt("the node");
  const fresh = !carriedOn(work, keep);
  let running = true;
  let ended = (): void => {};
  const done = new Promise<void>((resolve) => (ended = resolve));
  const connection = {
    getSlot: async () => ++kept.slot,
    getBalance: async () => (process.env["STAND_INS_RICH"] ? 1000 * LAMPORTS_PER_SOL : 0),
    getAccountInfo: async () => (laneAsked ? { owner: PROGRAM_ID, data: laneRules(laneAsked) } : null),
  };
  return {
    fresh,
    reason: fresh ? "no chain yet" : null,
    url: STAND_INS_NODE_URL,
    connection,
    payer: Keypair.fromSecretKey(Uint8Array.from(kept.payer)),
    program: new PublicKey(kept.program),
    models: [new PublicKey(kept.model)],
    genesis: { genesis_blockhash: kept.genesis, genesis_state_root: "root", genesis_time: 7 },
    postQuantumFrom: postQuantumKeys ? 12 : null,
    laneFrom: laneAsked ? 11 : null,
    done,
    isRunning: () => running,
    stop: () => {
      if (!running) return;
      trace("stop the node");
      saveKept();
      setTimeout(() => {
        running = false;
        ended();
      }, Number(STAND_INS_STOP_MS));
    },
  };
};

export class Llm {
  connection: unknown;
  payer: Key;
  stepPayer: Key;
  info: unknown;
  maxTxBytes: number;
  pollMs: number | undefined;
  pq: Map<string, unknown>;
  constructor(connection: unknown, payer: Key, _program: unknown, info: unknown, options: LlmGiven) {
    [this.connection, this.payer, this.info] = [connection, payer, info];
    [this.maxTxBytes, this.pollMs, this.pq, this.stepPayer] = [options.maxTxBytes, options.pollMs, options.pq ?? new Map(), options.stepPayer ?? payer];
    trace("write under a key", payer.publicKey.toBase58(), { maxTxBytes: options.maxTxBytes, pollMs: options.pollMs ?? null, stepPayer: this.stepPayer.publicKey.toBase58(), signsWith: this.pq.size });
  }
  async requirePq(owner: Key, key: { keyHash: Buffer }): Promise<void> {
    breakAt("a post-quantum key");
    const name = owner.publicKey.toBase58();
    trace("require a post-quantum key", name, kept.registered[name] ? "again" : "new");
    kept.registered[name] = key.keyHash.toString("hex");
    this.pq.set(name, key);
    saveKept();
  }
  async fundStepPayer(): Promise<void> {
    trace("fund the key that pays for Steps", this.stepPayer.publicKey.toBase58());
  }
  async sendAll(builders: (() => [{ keys: { pubkey: { toBase58(): string } }[]; data: Buffer }[]])[], what: string, options: object): Promise<void> {
    breakAt(what);
    for (const build of builders) for (const { keys, data } of build()[0]) trace("send", what, options, keys.map(({ pubkey }) => pubkey.toBase58()), data.toString("hex"));
  }
}

export const pq = {
  ...realPq,
  isActive: async () => {
    trace("look for the post-quantum program");
    return true;
  },
  readRecord: async (_connection: unknown, owner: PublicKey) => {
    const hash = kept.registered[owner.toBase58()];
    return hash ? { keyHash: Buffer.from(hash, "hex"), required: true } : null;
  },
};

class StandInSession {
  lastTx = "tx-made";
  model: unknown;
  session: PublicKey;
  constructor(model: unknown, session: PublicKey) {
    this.model = model;
    this.session = session;
  }
  get at() {
    const at = kept.sessions[this.session.toBase58()];
    if (!at) throw new Error("there is no such session");
    return at;
  }
  static async create(llm: { payer: Key }, model: unknown, { prompt, sampling, cosigners }: Turn): Promise<StandInSession> {
    const made = new this(model, Keypair.generate().publicKey);
    trace("open a session", llm.payer.publicKey.toBase58(), { kind: this.name, sampling, cosigners: (cosigners ?? []).map((k) => k.publicKey.toBase58()) });
    kept.sessions[made.session.toBase58()] = { tokens: [], nPrompt: 0, done: 1 };
    await made.append(prompt, 0, cosigners);
    return made;
  }
  static async attach(_llm: unknown, model: unknown, session: PublicKey): Promise<StandInSession> {
    trace("go on with a session", session.toBase58());
    return new this(model, session);
  }
  async append(tokens: number[], _maxNew: number, cosigners: Key[] = []): Promise<string> {
    breakAt("a turn");
    asked += 1;
    if (STAND_INS_BREAK === "the whole chain" && asked === 2) {
      fs.rmSync(path.join(process.env["TERMINAL_WORK"] ?? "", "stand-in.json"));
      saveKept = () => {};
      breakAt("the whole chain");
    }
    this.at.tokens.push(...tokens);
    this.at.nPrompt = this.at.tokens.length;
    this.at.done = 0;
    trace("ask", this.text(tokens), cosigners.map((k) => k.publicKey.toBase58()));
    saveKept();
    return `tx${this.at.nPrompt}`;
  }
  async rewind(n: number): Promise<void> {
    this.at.tokens.length = n;
    saveKept();
  }
  async close(): Promise<void> {
    delete kept.sessions[this.session.toBase58()];
  }
  async read() {
    return { ...this.at, tokens: [...this.at.tokens] };
  }
  async run({ onTokens, onProgress }: Listener) {
    await wait(Number(STAND_INS_ANSWER_MS));
    const question = this.text(this.at.tokens).split("user\n").pop()?.split("<|im_end|>")[0] ?? "";
    const words = [...String(this.at.nPrompt)].map((digit) => `${"bcdfghjklm"[Number(digit)]}ay`).join(" ");
    const tokens = bytesOf(/^What does|asks| say about /.test(question) ? `"We play ${words}!"` : `They ran to ${words} and sat down.`);
    onProgress?.({ sent: 1, writing: true });
    onTokens?.(tokens);
    this.at.tokens.push(...tokens);
    this.at.done = 1;
    saveKept();
    return { tokens, done: 1, sent: 2, slots: [1, 2], ms: 5 };
  }
  text(tokens: number[]): string {
    return Buffer.from(tokens).toString("utf8");
  }
}
export class StorySession extends StandInSession {}
export class LaneSession extends StandInSession {}
