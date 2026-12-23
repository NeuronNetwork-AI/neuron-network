import type { Chats } from "./chats.ts";
import type { Hear } from "./conversation.ts";
import { LIMITS } from "./limits.ts";
import { ChatError } from "./refusals.ts";
import type { ChatState, OfferedModel, Sent } from "./schemas.ts";

export type HoldersRule = { minUsd?: number; minFrom?: string | null };
export type Passes = { check: (pass: unknown) => Promise<unknown>; rule: () => HoldersRule; sweep: () => void };
export type Room = { id: string; name: string; line: string; holders?: boolean; chats: Pick<Chats, "has" | "info" | "send" | "sweep" | "watch"> | null };
export type Gated = (room: Room) => boolean;
export type Message = { chat: string | null; text: unknown; client: string; model: string | null; pass: string | null };
type OpenRoom = Room & { chats: NonNullable<Room["chats"]> };
type RoomsOptions = { live: () => ReadonlySet<string>; passes?: Passes | null; gated?: Gated };

const NO_WAY_TO_CHECK = "chats: a model kept for holders needs a way to check who holds";

const isOpen = (room: Room): room is OpenRoom => room.chats !== null;
const stopped = ({ name }: Room): ChatError => new ChatError("stopped", { message: `${name} has stopped running on the chain. Choose another model.` });

export class ChatRooms {
  readonly passes: Passes | null;
  readonly #rooms: Room[];
  readonly #live: RoomsOptions["live"];
  readonly #gated: Gated;

  constructor(rooms: Room[], { live, passes = null, gated = (room) => room.holders === true }: RoomsOptions) {
    if (rooms.some(({ holders }) => holders) && !passes) throw new Error(NO_WAY_TO_CHECK);
    this.#rooms = rooms;
    this.#live = live;
    this.#gated = gated;
    this.passes = passes;
  }

  #openRooms(): OpenRoom[] {
    return this.#rooms.filter(isOpen);
  }

  #isLive({ id }: Room): boolean {
    return this.#live().has(id);
  }

  #liveRooms(): OpenRoom[] {
    return this.#openRooms().filter((room) => this.#isLive(room));
  }

  offered(): OfferedModel[] {
    const rule = this.passes?.rule() ?? {};
    return this.#liveRooms().map((room) => ({ id: room.id, name: room.name, line: room.line, ...(this.#gated(room) ? { holders: true, ...rule } : {}) }));
  }

  info(): ChatState {
    const all = this.#openRooms().map(({ chats }) => chats.info());
    const sum = (count: "open" | "waiting" | "writing" | "replies"): number => all.reduce((total, info) => total + info[count], 0);
    const most = (limit: "textMax" | "maxNew"): number => Math.max(0, ...all.map((info) => info[limit])) || LIMITS[limit];
    return { open: sum("open"), waiting: sum("waiting"), writing: sum("writing"), replies: sum("replies"), textMax: most("textMax"), maxNew: most("maxNew"), models: this.offered() };
  }

  async send({ chat, text, client, model, pass }: Message): Promise<Sent> {
    const room = chat === null ? this.#roomForNew(model) : this.#roomToGoOn(chat);
    if (this.#gated(room)) {
      if (!this.passes) throw new Error(NO_WAY_TO_CHECK);
      await this.passes.check(pass);
      if (!this.#isLive(room)) throw stopped(room);
    }
    return room.chats.send(chat, text, client);
  }

  #roomOf(chat: string): OpenRoom | undefined {
    return this.#openRooms().find(({ chats }) => chats.has(chat));
  }

  #roomToGoOn(chat: string): OpenRoom {
    const room = this.#roomOf(chat);
    if (!room) throw new ChatError("gone");
    if (!this.#isLive(room)) throw new ChatError("stopped", { message: `${room.name} has stopped running on the chain, so this conversation can't go on. Start a new one with another model.` });
    return room;
  }

  #roomForNew(model: string | null): OpenRoom {
    if (model === null) return this.#onlyRoom();
    const room = this.#rooms.find(({ id }) => id === model);
    if (!room) throw new ChatError("model", { message: "That model isn't offered here." });
    if (!isOpen(room)) throw new ChatError("stopped", { message: `${room.name} is still being opened here. Try again in a minute, or choose another model.` });
    if (!this.#isLive(room)) throw stopped(room);
    return room;
  }

  #onlyRoom(): OpenRoom {
    const [only, ...others] = this.#liveRooms();
    if (others.length) throw new ChatError("model");
    if (!only) throw new ChatError("stopped");
    return only;
  }

  watch(chat: string, hear: Hear): (() => void) | null {
    return this.#roomOf(chat)?.chats.watch(chat, hear) ?? null;
  }

  sweep(): void {
    for (const { chats } of this.#openRooms()) chats.sweep();
    this.passes?.sweep();
  }
}
