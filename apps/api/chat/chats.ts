import crypto from "node:crypto";
import fs from "node:fs";
import { PublicKey } from "@solana/web3.js";
import { blocked } from "../moderation/index.ts";

export const LIMITS = {
  textMax: 500,
  maxNew: 192,
  maxSeq: 1024,
  slots: 3,
  running: 2,
  queueMax: 12,
  perClientChats: 3,
  perClientHour: 40,
  maxChats: 300,
  keepTurns: 40,
  idleMs: 30 * 60_000,
  watchedIdleMs: 3 * 3600_000,
  progressMs: 1000,
};
export type Limits = typeof LIMITS;
export type Log = (line: string) => void;

const HOUR_MS = 3600_000;
const FAILS_BEFORE_NEW = 3;
const RUN_LIMIT_MS = 300_000;
const SEED_BYTES = 6;
const CHAT_ID_BYTES = 12;
const SAMPLING = { temp: 0.7, minP: 0.1, repeat: 1.15, repeatWindow: 64 };
const NOT_FINISHED = "The chain didn't finish this reply. Send your message again.";
const CROWDED = "Too many people are talking to the model right now. Try again in a minute.";
const CROWDED_RETRY_S = 60;

const SYSTEM = "You are a helpful AI assistant named SmolLM, trained by Hugging Face. Keep your answers short and clear.";
const QWEN_SYSTEM = "You are Qwen, created by Alibaba Cloud. You are a helpful assistant. Keep your answers short and clear.";
const systemFor = (name: string): string => (/^qwen/i.test(name) ? QWEN_SYSTEM : SYSTEM);

type Ended = "ended" | "full" | "limit";
const ENDED = new Map<number, Ended>([[1, "ended"], [2, "full"], [3, "limit"]]);

type ChatErrorCode = "text" | "blocked" | "model" | "long" | "gone" | "busy" | "stopped" | "rate" | "many" | "full";

export class ChatError extends Error {
  readonly code: ChatErrorCode;
  readonly status: number;
  readonly retryIn: number | undefined;

  constructor(code: ChatErrorCode, status: number, message: string, retryIn?: number) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryIn = retryIn;
  }
}

const CONTROL_CHARACTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const CHAT_FORMAT_MARKS = /<\||\|>/;

export function cleanMessage(raw: unknown, textMax: number = LIMITS.textMax): string {
  if (typeof raw !== "string") throw new ChatError("text", 400, "Type a message first.");
  if (CONTROL_CHARACTERS.test(raw)) throw new ChatError("text", 400, "That message has characters that can't be sent. Type it again.");
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text) throw new ChatError("text", 400, "Type a message first.");
  if (text.length > textMax) throw new ChatError("text", 400, `A message can be up to ${textMax} characters. That one is ${text.length}.`);
  if (CHAT_FORMAT_MARKS.test(text)) throw new ChatError("text", 400, "A message can't contain <| or |>.");
  if (blocked(text)) throw new ChatError("blocked", 400, "That can't be written on the chain. Try saying it another way.");
  return text;
}

type Stats = { tokens: number; steps: number; slots: [number, number]; ms: number; ended: Ended; session: string; promptTx: string | null; answerSlot?: number };
type Turn = { n: number; text: string; ids: number[]; replyIds: number[]; reply: string; stats: Stats };
type TurnState = "waiting" | "starting" | "reading" | "writing";
type TurnNow = { n: number; text: string; state: TurnState; ahead: number; told: boolean; reply: string; session: string | null; promptTx: string | null; sent: number };
type Hello = {
  type: "hello";
  chat: string;
  model: { name: string };
  textMax: number;
  turns: (Stats & { turn: number; text: string; reply: string })[];
  now: (Pick<TurnNow, "text" | "state" | "ahead" | "reply" | "session" | "promptTx" | "sent"> & { turn: number }) | null;
  waiting: number;
};
export type ChatEvent =
  | Hello
  | { type: "you"; turn: number; text: string }
  | { type: "waiting"; turn: number; ahead: number }
  | { type: "starting"; turn: number }
  | { type: "start"; turn: number; session: string; promptTx: string | null; kept: number | null; of: number | null }
  | { type: "work"; turn: number; sent: number; writing: boolean; lane: true | undefined }
  | { type: "text"; turn: number; text: string }
  | (Stats & { type: "end"; turn: number; reply: string })
  | { type: "error"; turn: number; message: string }
  | { type: "closed"; message: string }
  | { type: "gone"; message: string };
type Hear = (event: ChatEvent) => void;

type Slot = { i: number; owner: Chat | null; busy: boolean; used: number; fails: number };
type Chat = { id: string; client: string; last: number; count: number; turns: Turn[]; now: TurnNow | null; slot: Slot | null; pos: number; subs: Set<Hear> };
type WaitingChat = Chat & { now: TurnNow };

type SlotId = Pick<Slot, "i">;
type Asked = { session: string; tx: string | null };
type RunHear = { onTokens: (tokens: number[]) => void; onProgress: (work: { sent: number; writing: boolean }) => void };
type Written = { tokens: number[]; nTokens: number; done: number; sent: number; slots: [number, number]; ms: number };

export type Backend = {
  model: { name: string };
  lane: boolean;
  maxSeq: number;
  systemIds: number[];
  piece: (token: number) => Buffer;
  turnIds: (text: string) => Promise<number[]>;
  made: (slot: SlotId) => boolean;
  holds: (slot: SlotId) => boolean;
  forget: (slot: SlotId) => void;
  start: (slot: SlotId, prompt: number[], maxNew: number) => Promise<Asked>;
  append: (slot: SlotId, ids: number[], maxNew: number) => Promise<Asked>;
  run: (slot: SlotId, hear: RunHear) => Promise<Written>;
};

export type ChatsInfo = { open: number; waiting: number; writing: number; replies: number; textMax: number; maxNew: number };
type Sent = { chat: string; turn: number; ahead: number };

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const withinTheHour = (times: number[], now: number): number[] => times.filter((sentAt) => sentAt > now - HOUR_MS);

export class Chats {
  readonly chats = new Map<string, Chat>();
  #backend: Backend;
  #limits: Limits;
  #now: () => number;
  #log: Log;
  #queue: WaitingChat[] = [];
  #running = 0;
  #slots: Slot[];
  #sent = new Map<string, number[]>();
  #served = 0;

  constructor(backend: Backend, { limits = {}, now = () => Date.now(), log = () => {} }: { limits?: Partial<Limits>; now?: () => number; log?: Log } = {}) {
    this.#backend = backend;
    this.#limits = { ...LIMITS, ...limits };
    if (this.#limits.slots <= this.#limits.running) throw new Error("chats: there must be more sessions than replies written at once");
    this.#now = now;
    this.#log = log;
    this.#slots = Array.from({ length: this.#limits.slots }, (_, i) => ({ i, owner: null, busy: false, used: 0, fails: 0 }));
  }

  info(): ChatsInfo {
    return { open: this.chats.size, waiting: this.#queue.length, writing: this.#running, replies: this.#served, textMax: this.#limits.textMax, maxNew: this.#limits.maxNew };
  }

  #chatOf(id: unknown): Chat | undefined {
    return typeof id === "string" ? this.chats.get(id) : undefined;
  }

  send(id: unknown, raw: unknown, client: string): Sent {
    const text = cleanMessage(raw, this.#limits.textMax);
    const known = id === null || id === undefined ? null : this.#chatOf(id);
    if (known === undefined) throw new ChatError("gone", 404, "That conversation has ended.");
    if (known) {
      known.client = client;
      if (known.now) throw new ChatError("busy", 409, "Wait for the answer to your last message.");
    }
    const t = this.#now();
    const times = withinTheHour(this.#sent.get(client) ?? [], t);
    if (times.length >= this.#limits.perClientHour) {
      throw new ChatError("rate", 429, `That's ${this.#limits.perClientHour} messages in an hour, the most one reader can send. Try again later.`, Math.ceil(((times[0] ?? t) + HOUR_MS - t) / 1000));
    }
    if (this.#queue.length >= this.#limits.queueMax) throw new ChatError("full", 503, CROWDED, CROWDED_RETRY_S);
    const chat = known ?? this.#open(client);
    times.push(t);
    this.#sent.set(client, times);
    chat.count += 1;
    chat.last = t;
    const now: TurnNow = { n: chat.count, text, state: "waiting", ahead: this.#queue.length, told: false, reply: "", session: null, promptTx: null, sent: 0 };
    const waiting = Object.assign(chat, { now });
    this.#queue.push(waiting);
    this.#emit(chat, { type: "you", turn: now.n, text });
    this.#pump();
    return { chat: chat.id, turn: now.n, ahead: Math.max(0, this.#queue.indexOf(waiting)) };
  }

  #open(client: string): Chat {
    const mine = [...this.chats.values()].filter((chat) => chat.client === client);
    for (const chat of mine.sort((a, b) => a.last - b.last)) {
      if (mine.length < this.#limits.perClientChats) break;
      if (chat.now) continue;
      this.#close(chat, "You opened another conversation, so this one ended.");
      mine.splice(mine.indexOf(chat), 1);
    }
    if (mine.length >= this.#limits.perClientChats) throw new ChatError("many", 429, "You have too many conversations open. Wait for an answer to finish.");
    if (this.chats.size >= this.#limits.maxChats) {
      const [oldest] = [...this.chats.values()].filter((chat) => !chat.now).sort((a, b) => a.last - b.last);
      if (!oldest) throw new ChatError("full", 503, CROWDED, CROWDED_RETRY_S);
      this.#close(oldest, "This conversation ended to make room for new ones.");
    }
    const id = crypto.randomBytes(CHAT_ID_BYTES).toString("base64url");
    const chat: Chat = { id, client, last: this.#now(), count: 0, turns: [], now: null, slot: null, pos: 0, subs: new Set() };
    this.chats.set(id, chat);
    return chat;
  }

  watch(id: unknown, write: Hear): (() => void) | null {
    const chat = this.#chatOf(id);
    if (!chat) return null;
    write(this.#hello(chat));
    chat.subs.add(write);
    return () => void chat.subs.delete(write);
  }

  #hello(chat: Chat): Hello {
    const { now } = chat;
    return {
      type: "hello",
      chat: chat.id,
      model: this.#backend.model,
      textMax: this.#limits.textMax,
      turns: chat.turns.map(({ n, text, reply, stats }) => ({ turn: n, text, reply, ...stats })),
      now: now && { turn: now.n, text: now.text, state: now.state, ahead: now.ahead, reply: now.reply, session: now.session, promptTx: now.promptTx, sent: now.sent },
      waiting: this.#queue.length,
    };
  }

  #emit(chat: Chat, event: ChatEvent): void {
    for (const write of chat.subs) {
      try {
        write(event);
      } catch {
        chat.subs.delete(write);
      }
    }
  }

  #close(chat: Chat, message: string): void {
    this.#emit(chat, { type: "closed", message });
    if (chat.slot?.owner === chat) chat.slot.owner = null;
    chat.subs.clear();
    this.chats.delete(chat.id);
  }

  sweep(): void {
    const t = this.#now();
    for (const chat of [...this.chats.values()]) {
      if (chat.now) continue;
      const idle = t - chat.last;
      if (idle > this.#limits.watchedIdleMs || (idle > this.#limits.idleMs && !chat.subs.size)) this.#close(chat, "This conversation ended after a long time without a message.");
    }
    for (const [client, times] of this.#sent) {
      const recent = withinTheHour(times, t);
      if (recent.length) this.#sent.set(client, recent);
      else this.#sent.delete(client);
    }
  }

  #pump(): void {
    while (this.#running < this.#limits.running) {
      const chat = this.#queue.shift();
      if (!chat) break;
      this.#running += 1;
      void this.#write(chat).finally(() => {
        this.#running -= 1;
        this.#pump();
      });
    }
    this.#queue.forEach((chat, ahead) => {
      if (chat.now.ahead === ahead && chat.now.told) return;
      chat.now.ahead = ahead;
      chat.now.told = true;
      this.#emit(chat, { type: "waiting", turn: chat.now.n, ahead });
    });
  }

  #slotFor(chat: Chat): { slot: Slot; own: boolean } {
    if (chat.slot?.owner === chat && !chat.slot.busy) return { slot: chat.slot, own: true };
    const idle = this.#slots.filter((slot) => !slot.busy);
    const spare = idle.filter(({ owner }) => !owner?.now || owner === chat);
    const isMade = (slot: Slot): number => Number(this.#backend.made(slot));
    const [slot] = (spare.length ? spare : idle).sort((a, b) => Number(!!a.owner) - Number(!!b.owner) || isMade(b) - isMade(a) || a.used - b.used);
    if (!slot) throw new Error("chats: no session free");
    if (slot.owner && slot.owner !== chat) {
      slot.owner.slot = null;
      slot.owner.pos = 0;
    }
    slot.owner = chat;
    chat.slot = slot;
    chat.pos = 0;
    return { slot, own: false };
  }

  #ask(chat: Chat, { slot, own }: { slot: Slot; own: boolean }, ids: number[]): { asked: Promise<Asked>; kept: number | null } {
    const { maxNew } = this.#limits;
    const backend = this.#backend;
    const fits = (held: number): boolean => held + ids.length + maxNew <= backend.maxSeq;
    if (own && backend.holds(slot) && chat.pos > 0 && fits(chat.pos)) return { asked: backend.append(slot, ids, maxNew), kept: null };
    const turns = chat.turns.slice();
    const held = (): number => backend.systemIds.length + turns.reduce((sum, turn) => sum + turn.ids.length + turn.replyIds.length, 0);
    while (turns.length && !fits(held())) turns.shift();
    if (!fits(held())) throw new ChatError("long", 400, "That message is too long for the model to answer.");
    const prompt = [...backend.systemIds, ...turns.flatMap((turn) => [...turn.ids, ...turn.replyIds]), ...ids];
    return { asked: backend.start(slot, prompt, maxNew), kept: turns.length };
  }

  async #write(chat: WaitingChat): Promise<void> {
    const turn = chat.now;
    const backend = this.#backend;
    let slot: Slot | null = null;
    try {
      turn.state = "starting";
      this.#emit(chat, { type: "starting", turn: turn.n });
      const ids = await backend.turnIds(turn.text);
      const got = this.#slotFor(chat);
      slot = got.slot;
      slot.busy = true;
      slot.used = this.#now();
      const { asked, kept } = this.#ask(chat, got, ids);
      const { session, tx } = await asked;
      Object.assign(turn, { state: "reading", session, promptTx: tx });
      this.#emit(chat, { type: "start", turn: turn.n, session, promptTx: tx, kept, of: kept === null ? null : chat.turns.length });
      const decoder = new TextDecoder("utf-8");
      let toldAt = 0;
      const say = (text: string): void => {
        if (!text) return;
        turn.reply += text;
        this.#emit(chat, { type: "text", turn: turn.n, text });
      };
      const out = await backend.run(slot, {
        onTokens: (tokens) => {
          turn.state = "writing";
          say(decoder.decode(Buffer.concat(tokens.map(backend.piece)), { stream: true }));
        },
        onProgress: ({ sent, writing }) => {
          turn.sent = sent;
          if (writing) turn.state = "writing";
          if (this.#now() - toldAt < this.#limits.progressMs) return;
          toldAt = this.#now();
          this.#emit(chat, { type: "work", turn: turn.n, sent, writing, lane: backend.lane || undefined });
        },
      });
      say(decoder.decode());
      chat.pos = out.nTokens;
      const stats: Stats = { tokens: out.tokens.length, steps: out.sent, slots: out.slots, ms: out.ms, ended: ENDED.get(out.done) ?? "ended", session, promptTx: tx, ...(backend.lane ? { answerSlot: out.slots[1] } : {}) };
      chat.turns.push({ n: turn.n, text: turn.text, ids, replyIds: out.tokens, reply: turn.reply, stats });
      if (chat.turns.length > this.#limits.keepTurns) chat.turns.shift();
      this.#served += 1;
      slot.fails = 0;
      this.#emit(chat, { type: "end", turn: turn.n, reply: turn.reply, ...stats });
    } catch (error) {
      if (!(error instanceof ChatError)) this.#log(`chats: a reply failed: ${messageOf(error)}`);
      if (slot) this.#giveUp(chat, slot);
      this.#emit(chat, { type: "error", turn: turn.n, message: error instanceof ChatError ? error.message : NOT_FINISHED });
    } finally {
      if (slot) slot.busy = false;
      Object.assign(chat, { now: null, last: this.#now() });
    }
  }

  #giveUp(chat: Chat, slot: Slot): void {
    if (slot.owner === chat) slot.owner = null;
    chat.slot = null;
    chat.pos = 0;
    slot.fails += 1;
    if (slot.fails < FAILS_BEFORE_NEW) return;
    this.#backend.forget(slot);
    slot.fails = 0;
  }
}

export type HoldersRule = { minUsd?: number; minFrom?: string | null };
export type Passes = { check: (pass: unknown) => Promise<unknown>; rule?: () => HoldersRule; sweep: () => void };
export type Room = { id: string; name: string; line: string; holders?: boolean; chats: Chats | null };
type OpenRoom = Room & { chats: Chats };
const isOpen = (room: Room): room is OpenRoom => room.chats !== null;
type OfferedModel = HoldersRule & { id: string; name: string; line: string; holders?: true };

export class ChatRooms {
  readonly passes: Passes | null;
  #rooms: Room[];
  #live: () => ReadonlySet<string>;
  #gated: (room: Room) => boolean;

  constructor(rooms: Room[], { live = () => new Set(), passes = null, gated = (room) => room.holders === true }: { live?: () => ReadonlySet<string>; passes?: Passes | null; gated?: (room: Room) => boolean } = {}) {
    if (rooms.some((room) => room.holders) && !passes) throw new Error("chats: a model kept for holders needs a way to check who holds");
    this.#rooms = rooms;
    this.#live = live;
    this.#gated = gated;
    this.passes = passes;
  }

  #openRooms(): OpenRoom[] {
    return this.#rooms.filter(isOpen);
  }

  #isLive({ id }: OpenRoom): boolean {
    return this.#live().has(id);
  }

  #liveRooms(): OpenRoom[] {
    return this.#openRooms().filter((room) => this.#isLive(room));
  }

  offered(): OfferedModel[] {
    const rule = this.passes?.rule?.() ?? {};
    return this.#liveRooms().map((room) => ({ id: room.id, name: room.name, line: room.line, ...(this.#gated(room) ? { holders: true, ...rule } : {}) }));
  }

  info(): ChatsInfo & { models: OfferedModel[] } {
    const all = this.#openRooms().map((room) => room.chats.info());
    const sum = (count: "open" | "waiting" | "writing" | "replies"): number => all.reduce((total, info) => total + info[count], 0);
    const most = (limit: "textMax" | "maxNew"): number => Math.max(0, ...all.map((info) => info[limit])) || LIMITS[limit];
    return { open: sum("open"), waiting: sum("waiting"), writing: sum("writing"), replies: sum("replies"), textMax: most("textMax"), maxNew: most("maxNew"), models: this.offered() };
  }

  #roomOf(id: unknown): OpenRoom | undefined {
    return typeof id === "string" ? this.#openRooms().find((room) => room.chats.chats.has(id)) : undefined;
  }

  async send(id: unknown, raw: unknown, client: string, model: string | null = null, pass: string | null = null): Promise<Sent> {
    const room = this.#roomFor(id, model);
    if (this.#gated(room)) {
      await this.passes?.check(pass);
      if (!this.#isLive(room)) throw new ChatError("stopped", 409, `${room.name} has stopped running on the chain. Choose another model.`);
    }
    return room.chats.send(id, raw, client);
  }

  #roomFor(id: unknown, model: string | null): OpenRoom {
    if (id !== null && id !== undefined) {
      const room = this.#roomOf(id);
      if (!room) throw new ChatError("gone", 404, "That conversation has ended.");
      if (!this.#isLive(room)) throw new ChatError("stopped", 409, `${room.name} has stopped running on the chain, so this conversation can't go on. Start a new one with another model.`);
      return room;
    }
    if (model === null) {
      const [only, ...others] = this.#liveRooms();
      if (others.length) throw new ChatError("model", 400, "Choose a model first.");
      if (!only) throw new ChatError("stopped", 409, "No model is running on the chain right now. Try again later.");
      return only;
    }
    const room = this.#rooms.find((listed) => listed.id === model);
    if (!room) throw new ChatError("model", 400, "That model isn't offered here.");
    if (!isOpen(room)) throw new ChatError("stopped", 409, `${room.name} is still being opened here. Try again in a minute, or choose another model.`);
    if (!this.#isLive(room)) throw new ChatError("stopped", 409, `${room.name} has stopped running on the chain. Choose another model.`);
    return room;
  }

  watch(id: unknown, write: Hear): (() => void) | null {
    return this.#roomOf(id)?.chats.watch(id, write) ?? null;
  }

  sweep(): void {
    for (const room of this.#openRooms()) room.chats.sweep();
    this.passes?.sweep();
  }
}

type Sampling = typeof SAMPLING & { seed: number };
type Prompt = { prompt: number[]; maxNew: number; sampling: Sampling };
type ChainSession = {
  session: PublicKey;
  lastTx: string | null;
  restart: (turn: Prompt) => Promise<unknown>;
  append: (ids: number[], maxNew: number) => Promise<string>;
  run: (options: RunHear & { timeoutMs: number }) => Promise<Written>;
  read: () => Promise<unknown>;
};
export type Llm = { payer: { publicKey: PublicKey } };
export type SessionKind = {
  onLane?: boolean;
  create: (llm: Llm, model: unknown, turn: Prompt) => Promise<ChainSession>;
  attach: (llm: Llm, model: unknown, address: PublicKey) => Promise<ChainSession>;
};
export type Chain = { node: { genesis: { genesis_blockhash: string } }; llm: Llm; model: { program: PublicKey; address: PublicKey } };
export type ModelInfo = { name: string; vocab: number[][]; max_seq: number; bos: number; chat_first?: string | null; chat_reply?: string | null };
export type Encoder = { encode: (text: string) => Promise<number[]> };
export type ModelAt = (info: ModelInfo, program: PublicKey, address: PublicKey) => Promise<unknown>;
type KeptSessions = { genesis?: unknown; maxSeq?: unknown; owner?: unknown; sessions?: [number, string][] };
type MadeSession = { genesis: string; session: ChainSession };

type ChainBackendOptions = {
  chain: () => Chain;
  llm?: () => Llm;
  info: ModelInfo;
  enc: Encoder;
  file?: string | null;
  name?: string;
  Session: SessionKind;
  modelAt: ModelAt;
  address?: () => PublicKey;
  system?: string;
};

function readKept(file: string): KeptSessions | null {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export function chainBackend({ chain, llm = () => chain().llm, info, enc, file = null, name = info.name, Session, modelAt, address = () => chain().model.address, system = systemFor(info.name) }: ChainBackendOptions): Backend & { init: () => Promise<void> } {
  if (!Session || !modelAt) throw new Error("chats: the chain's side needs Session and modelAt");
  const vocab = info.vocab.map((bytes) => Buffer.from(bytes));
  const systemStart = info.chat_first ?? "system\n";
  const replyStart = info.chat_reply ?? "";
  const genesis = (): string => chain().node.genesis.genesis_blockhash;
  const ownerOf = ({ payer }: Llm): string => payer.publicKey.toBase58();
  let model: { on: string; is: unknown } | null = null;
  const modelNow = async (): Promise<unknown> => {
    const on = genesis();
    if (model?.on !== on) model = { on, is: await modelAt(info, chain().model.program, address()) };
    return model.is;
  };
  const made = new Map<number, MadeSession>();
  const save = (): void => {
    if (!file) return;
    const sessions = [...made].filter(([, on]) => on.genesis === genesis()).map(([i, { session }]) => [i, session.session.toBase58()]);
    const next = `${file}.tmp`;
    fs.writeFileSync(next, JSON.stringify({ genesis: genesis(), maxSeq: info.max_seq, owner: ownerOf(llm()), sessions }));
    fs.renameSync(next, file);
  };
  const sessionOf = ({ i }: SlotId): ChainSession | null => {
    const found = made.get(i);
    return found?.genesis === genesis() ? found.session : null;
  };
  const sessionThere = (slot: SlotId, what: string): ChainSession => {
    const session = sessionOf(slot);
    if (!session) throw new Error(`chats: ${what} a session that isn't there`);
    return session;
  };
  const seed = (): number => crypto.randomBytes(SEED_BYTES).readUIntLE(0, SEED_BYTES);

  const backend: Backend & { init: () => Promise<void> } = {
    model: { name },
    lane: Session.onLane === true,
    maxSeq: info.max_seq,
    systemIds: [],
    async init() {
      backend.systemIds = [info.bos, ...(await enc.encode(`${systemStart}${system}`))];
      const kept = file ? readKept(file) : null;
      if (!kept) return;
      const keptOwner = kept.owner ?? ownerOf(chain().llm);
      if (kept.genesis !== genesis() || kept.maxSeq !== info.max_seq || keptOwner !== ownerOf(llm())) return;
      const chatModel = await modelNow();
      for (const [i, at] of kept.sessions ?? []) {
        const session = await Session.attach(llm(), chatModel, new PublicKey(at));
        const isThere = await session.read().then(() => true, () => false);
        if (isThere) made.set(i, { genesis: genesis(), session });
      }
    },
    piece: (token) => vocab[token] ?? Buffer.alloc(0),
    turnIds: (text) => enc.encode(`<|im_end|>\n<|im_start|>user\n${text}<|im_end|>\n<|im_start|>assistant\n${replyStart}`),
    made: (slot) => sessionOf(slot) !== null,
    holds: (slot) => sessionOf(slot) !== null,
    forget({ i }) {
      made.delete(i);
      save();
    },
    async start(slot, prompt, maxNew) {
      const chatModel = await modelNow();
      const turn = { prompt, maxNew, sampling: { ...SAMPLING, seed: seed() } };
      let session = sessionOf(slot);
      if (session) {
        await session.restart(turn);
      } else {
        session = await Session.create(llm(), chatModel, turn);
        made.set(slot.i, { genesis: genesis(), session });
        save();
      }
      return { session: session.session.toBase58(), tx: session.lastTx };
    },
    async append(slot, ids, maxNew) {
      const session = sessionThere(slot, "append to");
      const tx = await session.append(ids, maxNew);
      return { session: session.session.toBase58(), tx };
    },
    run: async (slot, hear) => sessionThere(slot, "run").run({ ...hear, timeoutMs: RUN_LIMIT_MS }),
  };
  return backend;
}
