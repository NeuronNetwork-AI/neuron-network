import type { Conversation, Turn } from "./conversation.ts";
import type { Limits } from "./limits.ts";
import { TooLongForModel } from "./refusals.ts";

const FAILS_BEFORE_NEW = 3;

export type SlotId = { readonly i: number };
export type Slot = SlotId & { owner: Conversation | null; isBusy: boolean; usedAt: number; fails: number; held: number };
export type Asked = { session: string; tx: string | null };
export type Hearing = { onTokens: (tokens: number[]) => void; onProgress: (work: { sent: number; writing: boolean }) => void };
export type Written = { tokens: number[]; nTokens: number; done: number; sent: number; slots: [number, number]; ms: number };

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
  run: (slot: SlotId, hear: Hearing) => Promise<Written>;
};

const lengthOf = ({ ids, replyIds }: Turn): number => ids.length + replyIds.length;

export class Sessions {
  readonly #backend: Backend;
  readonly #maxNew: number;
  readonly #slots: Slot[];

  constructor(backend: Backend, { slots, maxNew }: Pick<Limits, "slots" | "maxNew">) {
    this.#backend = backend;
    this.#maxNew = maxNew;
    this.#slots = Array.from({ length: slots }, (_, i) => ({ i, owner: null, isBusy: false, usedAt: 0, fails: 0, held: 0 }));
  }

  borrow(conversation: Conversation, now: number): Slot {
    const slot = this.#slotOf(conversation) ?? this.#nextSlot();
    if (slot.owner !== conversation) Object.assign(slot, { owner: conversation, held: 0 });
    slot.isBusy = true;
    slot.usedAt = now;
    return slot;
  }

  #slotOf(conversation: Conversation): Slot | undefined {
    return this.#slots.find(({ owner }) => owner === conversation);
  }

  #nextSlot(): Slot {
    const idle = this.#slots.filter(({ isBusy }) => !isBusy);
    const spare = idle.filter(({ owner }) => !owner?.now);
    const isMade = (slot: Slot): number => Number(this.#backend.made(slot));
    const [next] = (spare.length ? spare : idle).sort((a, b) => Number(!!a.owner) - Number(!!b.owner) || isMade(b) - isMade(a) || a.usedAt - b.usedAt);
    if (!next) throw new Error("chats: no session free");
    return next;
  }

  ask(slot: Slot, ids: number[], turns: Turn[]): { asked: Promise<Asked>; kept: number | null } {
    const { systemIds, maxSeq } = this.#backend;
    const fits = (held: number): boolean => held + ids.length + this.#maxNew <= maxSeq;
    if (slot.held > 0 && this.#backend.holds(slot) && fits(slot.held)) return { asked: this.#backend.append(slot, ids, this.#maxNew), kept: null };
    const kept = turns.slice();
    let held = kept.reduce((sum, turn) => sum + lengthOf(turn), systemIds.length);
    while (!fits(held)) {
      const oldest = kept.shift();
      if (!oldest) throw new TooLongForModel();
      held -= lengthOf(oldest);
    }
    const prompt = [...systemIds, ...kept.flatMap((turn) => [...turn.ids, ...turn.replyIds]), ...ids];
    return { asked: this.#backend.start(slot, prompt, this.#maxNew), kept: kept.length };
  }

  wrote(slot: Slot, held: number): void {
    slot.held = held;
    slot.fails = 0;
  }

  giveBack(slot: Slot): void {
    slot.isBusy = false;
  }

  giveUp(slot: Slot): void {
    slot.owner = null;
    slot.fails += 1;
    if (slot.fails < FAILS_BEFORE_NEW) return;
    slot.fails = 0;
    this.#backend.forget(slot);
  }

  letGo(conversation: Conversation): void {
    const slot = this.#slotOf(conversation);
    if (slot) slot.owner = null;
  }
}
