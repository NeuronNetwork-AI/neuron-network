import { Conversation } from "./conversation.ts";
import type { Hear, TurnNow } from "./conversation.ts";
import { LIMITS } from "./limits.ts";
import type { Limits, Log } from "./limits.ts";
import { cleanMessage } from "./message.ts";
import { ChatError } from "./refusals.ts";
import { writeReply } from "./reply.ts";
import type { ChatCounts, Sent } from "./schemas.ts";
import { Sessions } from "./sessions.ts";
import type { Backend } from "./sessions.ts";

const HOUR_MS = 3600_000;

type InLine = { conversation: Conversation; turn: TurnNow };
type ChatsOptions = { limits?: Partial<Limits>; now?: () => number; log?: Log };

const withinTheHour = (times: number[], now: number): number[] => times.filter((sentAt) => sentAt > now - HOUR_MS);
const longestLeftFirst = (a: Conversation, b: Conversation): number => a.lastUsedAt - b.lastUsedAt;

export class Chats {
  readonly #open = new Map<string, Conversation>();
  readonly #backend: Backend;
  readonly #sessions: Sessions;
  readonly #limits: Limits;
  readonly #now: () => number;
  readonly #log: Log;
  readonly #line: InLine[] = [];
  readonly #sentAt = new Map<string, number[]>();
  #writing = 0;
  #replies = 0;

  constructor(backend: Backend, { limits = {}, now = () => Date.now(), log = () => {} }: ChatsOptions = {}) {
    this.#limits = { ...LIMITS, ...limits };
    if (this.#limits.slots <= this.#limits.running) throw new Error("chats: there must be more sessions than replies written at once");
    this.#backend = backend;
    this.#sessions = new Sessions(backend, this.#limits);
    this.#now = now;
    this.#log = log;
  }

  info(): ChatCounts {
    return { open: this.#open.size, waiting: this.#line.length, writing: this.#writing, replies: this.#replies, textMax: this.#limits.textMax, maxNew: this.#limits.maxNew };
  }

  has(id: string): boolean {
    return this.#open.has(id);
  }

  send(id: string | null, raw: unknown, client: string): Sent {
    const text = cleanMessage(raw, this.#limits.textMax);
    const known = id === null ? null : this.#toGoOn(id, client);
    const now = this.#now();
    const times = this.#sentThisHour(client, now);
    if (this.#line.length >= this.#limits.queueMax) throw new ChatError("full");
    const conversation = known ?? this.#openOne(client, now);
    this.#sentAt.set(client, [...times, now]);
    const turn = conversation.take(text, { ahead: this.#line.length, at: now });
    const inLine = { conversation, turn };
    this.#line.push(inLine);
    conversation.tell({ type: "you", turn: turn.n, text });
    this.#writeNext();
    return { chat: conversation.id, turn: turn.n, ahead: Math.max(0, this.#line.indexOf(inLine)) };
  }

  #toGoOn(id: string, client: string): Conversation {
    const conversation = this.#open.get(id);
    if (!conversation) throw new ChatError("gone");
    conversation.client = client;
    if (conversation.now) throw new ChatError("busy");
    return conversation;
  }

  #sentThisHour(client: string, now: number): number[] {
    const { perClientHour } = this.#limits;
    const times = withinTheHour(this.#sentAt.get(client) ?? [], now);
    const [earliest = now] = times;
    if (times.length < perClientHour) return times;
    throw new ChatError("rate", {
      message: `That's ${perClientHour} messages in an hour, the most one reader can send. Try again later.`,
      retryIn: Math.ceil((earliest + HOUR_MS - now) / 1000),
    });
  }

  #openOne(client: string, now: number): Conversation {
    this.#makeRoomFor(client);
    if (this.#open.size >= this.#limits.maxChats) {
      const [oldest] = [...this.#open.values()].filter((conversation) => !conversation.now).sort(longestLeftFirst);
      if (!oldest) throw new ChatError("full");
      this.#close(oldest, "This conversation ended to make room for new ones.");
    }
    const conversation = new Conversation(client, now);
    this.#open.set(conversation.id, conversation);
    return conversation;
  }

  #makeRoomFor(client: string): void {
    const theirs = [...this.#open.values()].filter((conversation) => conversation.client === client).sort(longestLeftFirst);
    for (const conversation of theirs) {
      if (theirs.length < this.#limits.perClientChats) break;
      if (conversation.now) continue;
      this.#close(conversation, "You opened another conversation, so this one ended.");
      theirs.splice(theirs.indexOf(conversation), 1);
    }
    if (theirs.length >= this.#limits.perClientChats) throw new ChatError("many");
  }

  watch(id: string, hear: Hear): (() => void) | null {
    const conversation = this.#open.get(id);
    if (!conversation) return null;
    hear({ type: "hello", chat: id, model: this.#backend.model, textMax: this.#limits.textMax, ...conversation.soFar(), waiting: this.#line.length });
    return conversation.watch(hear);
  }

  #close(conversation: Conversation, message: string): void {
    conversation.close(message);
    this.#sessions.letGo(conversation);
    this.#open.delete(conversation.id);
  }

  sweep(): void {
    const now = this.#now();
    for (const conversation of [...this.#open.values()]) {
      if (!conversation.now && now - conversation.lastUsedAt > this.#idleMsOf(conversation)) this.#close(conversation, "This conversation ended after a long time without a message.");
    }
    for (const [client, times] of this.#sentAt) {
      const recent = withinTheHour(times, now);
      if (recent.length) this.#sentAt.set(client, recent);
      else this.#sentAt.delete(client);
    }
  }

  #idleMsOf({ isWatched }: Conversation): number {
    return isWatched ? this.#limits.watchedIdleMs : Math.min(this.#limits.idleMs, this.#limits.watchedIdleMs);
  }

  #writeNext(): void {
    while (this.#writing < this.#limits.running) {
      const next = this.#line.shift();
      if (!next) break;
      this.#write(next);
    }
    this.#line.forEach(({ conversation, turn }, ahead) => {
      if (turn.ahead === ahead && turn.isToldAhead) return;
      Object.assign(turn, { ahead, isToldAhead: true });
      conversation.tell({ type: "waiting", turn: turn.n, ahead });
    });
  }

  #write({ conversation, turn }: InLine): void {
    this.#writing += 1;
    void writeReply(conversation, turn, { backend: this.#backend, sessions: this.#sessions, limits: this.#limits, now: this.#now, log: this.#log }).then((isWritten) => {
      this.#replies += Number(isWritten);
      this.#writing -= 1;
      this.#writeNext();
    });
  }
}
