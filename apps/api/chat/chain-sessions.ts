import { PublicKey } from "@solana/web3.js";
import crypto from "node:crypto";
import type { ModelFile, ModelOnChain } from "../../../packages/model-client/index.cjs";
import { keep, readKept } from "./kept-sessions.ts";
import { messageOf } from "./limits.ts";
import type { Log } from "./limits.ts";
import { systemFor, systemText, turnText } from "./prompt.ts";
import type { ChatFormat } from "./prompt.ts";
import type { Asked, Backend, Hearing, SlotId, Written } from "./sessions.ts";

const RUN_LIMIT_MS = 300_000;
const SEED_BYTES = 6;
const SAMPLING = { temp: 0.7, minP: 0.1, repeat: 1.15, repeatWindow: 64 };

type Prompt = { prompt: number[]; maxNew: number; sampling: typeof SAMPLING & { seed: number } };
type ChainSession = {
  session: PublicKey;
  lastTx?: string | null;
  restart: (turn: Prompt) => Promise<unknown>;
  append: (ids: number[], maxNew: number) => Promise<string | undefined>;
  run: (options: Hearing & { timeoutMs: number }) => Promise<Written>;
  read: () => Promise<unknown>;
};
type Made = { genesis: string; session: ChainSession };

export type Llm = { payer: { publicKey: PublicKey }; fundStepPayer: () => Promise<unknown> };
type SessionKind = {
  onLane?: boolean;
  create: (llm: Llm, model: ModelOnChain, turn: Prompt) => Promise<ChainSession>;
  attach: (llm: Llm, model: ModelOnChain, address: PublicKey) => Promise<ChainSession>;
};
type Chain = { node: { genesis: { genesis_blockhash: string } }; llm: Llm; model: { program: PublicKey; address: PublicKey } };
export type ModelInfo = ChatFormat & ModelFile;
export type Encoder = { encode: (text: string) => Promise<number[]> };
type ModelAt = (info: ModelInfo, program: PublicKey, address: PublicKey) => Promise<ModelOnChain>;
export type ChainParts = { chain: () => Chain; llm?: () => Llm; Session: SessionKind; modelAt: ModelAt };
type SessionsOf = ChainParts & { info: ModelInfo; enc: Encoder; log: Log; file?: string | null; name?: string; address?: () => PublicKey; system?: string };

const ownerOf = ({ payer }: Llm): string => payer.publicKey.toBase58();
const seed = (): number => crypto.randomBytes(SEED_BYTES).readUIntLE(0, SEED_BYTES);

class MadeSessions {
  readonly #chain: () => Chain;
  readonly #llm: () => Llm;
  readonly #info: ModelInfo;
  readonly #file: string | null;
  readonly #log: Log;
  readonly #Session: SessionKind;
  readonly #modelAt: ModelAt;
  readonly #address: () => PublicKey;
  readonly #made = new Map<number, Made>();
  #model: { genesis: string; found: ModelOnChain } | null = null;

  constructor({ chain, llm = () => chain().llm, info, log, file = null, Session, modelAt, address = () => chain().model.address }: SessionsOf) {
    this.#chain = chain;
    this.#llm = llm;
    this.#info = info;
    this.#file = file;
    this.#log = log;
    this.#Session = Session;
    this.#modelAt = modelAt;
    this.#address = address;
  }

  get #genesis(): string {
    return this.#chain().node.genesis.genesis_blockhash;
  }

  async #modelNow(): Promise<ModelOnChain> {
    const genesis = this.#genesis;
    if (this.#model?.genesis !== genesis) this.#model = { genesis, found: await this.#modelAt(this.#info, this.#chain().model.program, this.#address()) };
    return this.#model.found;
  }

  has(slot: SlotId): boolean {
    return this.#of(slot) !== null;
  }

  #of({ i }: SlotId): ChainSession | null {
    const made = this.#made.get(i);
    return made?.genesis === this.#genesis ? made.session : null;
  }

  #there(slot: SlotId, what: string): ChainSession {
    const session = this.#of(slot);
    if (!session) throw new Error(`chats: ${what} a session that isn't there`);
    return session;
  }

  async takeBack(): Promise<void> {
    const kept = this.#file ? readKept(this.#file, ownerOf(this.#chain().llm)) : null;
    if (!kept || kept.genesis !== this.#genesis || kept.maxSeq !== this.#info.max_seq || kept.owner !== ownerOf(this.#llm())) return;
    const model = await this.#modelNow();
    for (const [i, address] of kept.sessions) {
      const session = await this.#Session.attach(this.#llm(), model, new PublicKey(address));
      const isThere = await session.read().then(() => true, () => false);
      if (isThere) this.#made.set(i, { genesis: this.#genesis, session });
    }
  }

  async start(slot: SlotId, prompt: number[], maxNew: number): Promise<Asked> {
    const model = await this.#modelNow();
    const turn = { prompt, maxNew, sampling: { ...SAMPLING, seed: seed() } };
    let session = this.#of(slot);
    if (session) {
      await session.restart(turn);
    } else {
      session = await this.#Session.create(this.#llm(), model, turn);
      this.#made.set(slot.i, { genesis: this.#genesis, session });
      this.#save();
    }
    return { session: session.session.toBase58(), tx: session.lastTx ?? null };
  }

  async append(slot: SlotId, ids: number[], maxNew: number): Promise<Asked> {
    const session = this.#there(slot, "append to");
    const tx = await session.append(ids, maxNew);
    return { session: session.session.toBase58(), tx: tx ?? null };
  }

  async run(slot: SlotId, hear: Hearing): Promise<Written> {
    return this.#there(slot, "run").run({ ...hear, timeoutMs: RUN_LIMIT_MS });
  }

  forget({ i }: SlotId): void {
    this.#made.delete(i);
    this.#save();
  }

  #save(): void {
    if (!this.#file) return;
    const genesis = this.#genesis;
    const sessions = [...this.#made].filter(([, made]) => made.genesis === genesis).map(([i, { session }]): [number, string] => [i, session.session.toBase58()]);
    try {
      keep(this.#file, { genesis, maxSeq: this.#info.max_seq, owner: ownerOf(this.#llm()), sessions });
    } catch (error) {
      this.#log(`chats: the sessions' addresses weren't kept in ${this.#file}: ${messageOf(error)}`);
    }
  }
}

export async function chainSessions(parts: SessionsOf): Promise<Backend> {
  const { info, enc, Session, modelAt, name = info.name, system = systemFor(info.name) } = parts;
  if (!Session || !modelAt) throw new Error("chats: the chain's side needs Session and modelAt");
  const vocab = info.vocab.map((bytes) => Buffer.from(bytes));
  const systemIds = [info.bos, ...(await enc.encode(systemText(info, system)))];
  const sessions = new MadeSessions(parts);
  await sessions.takeBack();
  return {
    model: { name },
    lane: Session.onLane === true,
    maxSeq: info.max_seq,
    systemIds,
    piece: (token) => vocab[token] ?? Buffer.alloc(0),
    turnIds: (text) => enc.encode(turnText(info, text)),
    holds: (slot) => sessions.has(slot),
    forget: (slot) => sessions.forget(slot),
    start: (slot, prompt, maxNew) => sessions.start(slot, prompt, maxNew),
    append: (slot, ids, maxNew) => sessions.append(slot, ids, maxNew),
    run: (slot, hear) => sessions.run(slot, hear),
  };
}
