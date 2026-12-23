import crypto from "node:crypto";
import type { ChatEvent, Hello, ReplyFacts } from "./schemas.ts";

const ID_BYTES = 12;

export type Hear = (event: ChatEvent) => void;
export type Turn = { n: number; text: string; ids: number[]; replyIds: number[]; reply: string; facts: ReplyFacts };
export type TurnNow = Omit<NonNullable<Hello["now"]>, "turn"> & { n: number; isToldAhead: boolean };

export class Conversation {
  readonly id = crypto.randomBytes(ID_BYTES).toString("base64url");
  readonly turns: Turn[] = [];
  client: string;
  lastUsedAt: number;
  now: TurnNow | null = null;
  #count = 0;
  #watchers = new Set<Hear>();

  constructor(client: string, openedAt: number) {
    this.client = client;
    this.lastUsedAt = openedAt;
  }

  get isWatched(): boolean {
    return this.#watchers.size > 0;
  }

  take(text: string, { ahead, at }: { ahead: number; at: number }): TurnNow {
    this.#count += 1;
    this.lastUsedAt = at;
    this.now = { n: this.#count, text, state: "waiting", ahead, isToldAhead: false, reply: "", session: null, promptTx: null, sent: 0 };
    return this.now;
  }

  remember(turn: Turn, most: number): void {
    this.turns.push(turn);
    if (this.turns.length > most) this.turns.shift();
  }

  answered(at: number): void {
    this.now = null;
    this.lastUsedAt = at;
  }

  soFar(): Pick<Hello, "turns" | "now"> {
    const { now } = this;
    return {
      turns: this.turns.map(({ n, text, reply, facts }) => ({ turn: n, text, reply, ...facts })),
      now: now && { turn: now.n, text: now.text, state: now.state, ahead: now.ahead, reply: now.reply, session: now.session, promptTx: now.promptTx, sent: now.sent },
    };
  }

  watch(hear: Hear): () => void {
    this.#watchers.add(hear);
    return () => void this.#watchers.delete(hear);
  }

  tell(event: ChatEvent): void {
    for (const hear of this.#watchers) {
      try {
        hear(event);
      } catch {
        this.#watchers.delete(hear);
      }
    }
  }

  close(message: string): void {
    this.tell({ type: "closed", message });
    this.#watchers.clear();
  }
}
