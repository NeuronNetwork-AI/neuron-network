import { ed25519 } from "@noble/curves/ed25519";
import { Keypair } from "@solana/web3.js";
import type { PublicKey } from "@solana/web3.js";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { loadCast, openFeed, openState, openStory } from "../../index.ts";
import type { Answer, Chain, ChainModel, FirstTurn, Listener, Llm, Picks, Profiles } from "../../ports.ts";
import type { SentEvent } from "../../feed.ts";
import type { StoryGiven } from "../../telling.ts";

const CAST_FILE = loadCast();
export const INFO = { name: "a-model", bos: 1, fingerprint: "ab", blob_len: 9, max_seq: 100_000 };
const vocab = Array.from({ length: 256 }, (_, i) => Buffer.from([i]));
let made = 0;
export const keypair = (): Keypair => Keypair.fromSeed(crypto.createHash("sha256").update(`the world's key ${made++}`).digest());
export const address = (): PublicKey => keypair().publicKey;
const [PROGRAM, MODEL_AT] = [address(), address()];
const sign = (signer: Keypair, message: string): string => Buffer.from(ed25519.sign(Buffer.from(message, "utf8"), signer.secretKey.slice(0, 32))).toString("base64");
const spelled = (count: number): string => [...String(count)].map((digit) => "bcdfghjklm"[Number(digit)]).join("a");
const bytes = (text: string): number[] => [...Buffer.from(text, "utf8")];

type Kept = { tokens: number[]; done: number; nPrompt: number };
type Story = Awaited<ReturnType<typeof openStory>>;

class World {
  readonly sessions = new Map<string, Kept>();
  readonly asked: string[] = [];
  readonly genesis = [address().toBase58(), address().toBase58(), address().toBase58()];
  breaks = 0;
  slot = 10;
  restarts = 0;
  chains = 1;
  keepsChain = true;
  count = 0;
  reply: ((question: string, count: number) => string | null | undefined) | null = null;
  chain = this.boot(true);
  readonly Session = sessionsIn(this);

  boot(fresh: boolean): Chain {
    const genesis_blockhash = this.genesis[this.chains - 1] ?? "";
    return {
      llm: {} as Llm,
      keys: null,
      model: { vocab, parts: [], address: MODEL_AT },
      node: { fresh, url: "http://node.test", program: PROGRAM, genesis: { genesis_blockhash }, connection: { getSlot: async () => ++this.slot } },
    };
  }

  readonly restart = async (): Promise<void> => {
    this.restarts += 1;
    if (!this.keepsChain) this.chains += 1;
    this.chain = this.boot(!this.keepsChain);
  };

  answer(prompt: string): string {
    const question = prompt.split("user\n").at(-1)?.split("<|im_end|>")[0] ?? "";
    const count = ++this.count;
    const own = this.reply?.(question, count);
    if (own !== null && own !== undefined) return own;
    const words = ["Wo", "it", "tho", "pla"].map((start) => start + spelled(count)).join(" ");
    return /^What does|asks| say about /.test(question) ? `"${words}!"` : `${words}.`;
  }

  questions(): string[] {
    return this.asked.map((prompt) => (prompt.split("user\n")[1] ?? "").split("<|im_end|>")[0] ?? "").filter(Boolean);
  }
}

function sessionsIn(w: World) {
  return class Session {
    readonly model: ChainModel;
    readonly session: PublicKey;
    lastTx = "";

    constructor(model: ChainModel, key: PublicKey) {
      [this.model, this.session] = [model, key];
    }

    get at(): Kept {
      const kept = w.sessions.get(this.session.toBase58());
      if (!kept) throw new Error("gone");
      return kept;
    }

    static async create(_llm: Llm, model: ChainModel, { prompt }: FirstTurn): Promise<Session> {
      const session = new this(model, address());
      w.sessions.set(session.session.toBase58(), { tokens: [], done: 1, nPrompt: 0 });
      session.lastTx = await session.append(prompt);
      return session;
    }

    static async attach(_llm: Llm, model: ChainModel, key: PublicKey): Promise<Session> {
      return new this(model, key);
    }

    async append(tokens: number[], _maxNew?: number, _cosigners?: Keypair[]): Promise<string> {
      if (w.breaks > 0) {
        w.breaks -= 1;
        throw new Error("the node went away");
      }
      this.at.tokens.push(...tokens);
      this.at.nPrompt = this.at.tokens.length;
      this.at.done = 0;
      w.asked.push(Buffer.from(tokens).toString());
      return `tx${w.asked.length}`;
    }

    async rewind(tokens: number): Promise<void> {
      if (this.at.done === 0) throw new Error("the answer isn't finished");
      this.at.tokens.length = tokens;
    }

    async close(): Promise<void> {
      w.sessions.delete(this.session.toBase58());
    }

    async read(): Promise<Kept> {
      return { ...this.at, tokens: [...this.at.tokens] };
    }

    async run({ onTokens, onProgress }: Listener): Promise<Answer> {
      const tokens = bytes(w.answer(this.text(this.at.tokens)));
      onProgress?.({ sent: 1, writing: true });
      onTokens(tokens);
      this.at.tokens.push(...tokens);
      this.at.done = 1;
      return { tokens, done: 1, sent: 2, slots: [1, 2], ms: 5 };
    }

    text(tokens: number[]): string {
      return Buffer.from(tokens).toString("utf8");
    }
  };
}

export const world = (): World => new World();

export function place(t: Pick<TestContext, "after">): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-story-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export async function told(dir: string, w: World, { turns = 4, profiles = null, picks = null, ...more }: Partial<StoryGiven> & { log?: (line: string) => void; profiles?: Profiles | null; picks?: Picks | null } = {}) {
  const feed = openFeed({ recording: true });
  const state = openState({ file: path.join(dir, "state.json"), model: INFO.name });
  const saved = state.load();
  if (saved) feed.restore(saved);
  const said: string[] = [];
  const story = await openStory({
    state, saved, feed, info: INFO, encode: async (text) => bytes(text), castFile: CAST_FILE, seed: 6,
    chain: () => w.chain, restart: w.restart, onNewChain: () => {}, Session: w.Session, lane: false, kept: w.keepsChain,
    turns, seasonTurns: Infinity, pauseMs: 0, sleep: async () => {}, soFar: false, asks: { file: path.join(dir, "asks.jsonl") }, recordFile: path.join(dir, "story.jsonl"), pages: null,
    stopping: () => false, debug: false, log: (line) => said.push(line), ...more,
  });
  await story.carryOn({ picks, profiles });
  const events = <Type extends SentEvent["type"]>(type: Type) => feed.recorded.filter((event): event is Extract<SentEvent, { type: Type }> => event.type === type);
  return { story, feed, state, said, events };
}

export const entriesOf = (dir: string, name = "story.jsonl"): Record<string, unknown>[] => fs.readFileSync(path.join(dir, name), "utf8").trim().split("\n").map((line) => JSON.parse(line));

export function ask(story: Story, to: string, signer = keypair()) {
  if (!story.asks) throw new Error("the story takes no questions");
  const { sign: message } = story.asks.prepare({ wallet: signer.publicKey.toBase58(), to, text: "What is it?" }, to);
  return story.asks.submit({ message, signature: sign(signer, message) }, to);
}
