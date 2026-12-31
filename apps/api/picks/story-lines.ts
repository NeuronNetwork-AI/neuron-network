import { isMark } from "./message.ts";
import type { ReaderPick } from "./message.ts";

const HELD_LINES = 3000;
const LEAVING_LINES = 300;
const READERS_PER_LINE = 3;
const LINES_BEFORE = 4;
const LONGEST_ENTRY_BYTES = 2048;
export const HELD_BYTES = HELD_LINES * LONGEST_ENTRY_BYTES;

export type CastMember = { id: string; name: string };
export type StoryLine = { type: "line"; n: number; chapter: number; who: string; name?: string | undefined; kind: string; question: string; line: string; raw: string };
export type StoryEntry = StoryLine | { type: "start" | "chapter" | "pass" };
export type LineBefore = { who: string; name: string; kind: string; line: string };
export type DealtLine = { n: number; chapter: number; who: string; name: string; kind: string; question: string; line: string; exact?: string | undefined; before: LineBefore[] };

type HeldLine = { id: string; seq: number; entry: StoryLine; picks: Map<string, ReaderPick> };
export type ChosenLine = { id: string; n: number };

const withoutQuotesAndEnd = (text: string): string => String(text || "").replace(/["“”]/g, "").trim().replace(/[.,;:!?]+$/, "");
const marksOn = ({ picks }: HeldLine): number => [...picks.values()].filter(isMark).length;

export class StoryLines {
  readonly #cast: CastMember[];
  readonly #byId = new Map<string, HeldLine>();
  #lines: HeldLine[] = [];
  #left = 0;

  constructor(cast: CastMember[]) {
    this.#cast = cast;
  }

  add(entry: StoryEntry, id: string): void {
    if (entry?.type !== "line" || !id || this.#byId.has(id)) return;
    const line = { id, seq: this.#left + this.#lines.length, entry, picks: new Map<string, ReaderPick>() };
    this.#lines.push(line);
    this.#byId.set(id, line);
    if (this.#lines.length > HELD_LINES) this.#dropOldest();
  }

  clear(): void {
    this.#left += this.#lines.length;
    this.#lines = [];
    this.#byId.clear();
  }

  holds(id: string): boolean {
    return this.#byId.has(id);
  }

  isPickedBy(id: string, wallet: string): boolean {
    return this.#byId.get(id)?.picks.has(wallet) ?? false;
  }

  mark(id: string, wallet: string, pick: ReaderPick): void {
    this.#byId.get(id)?.picks.set(wallet, pick);
  }

  choose(count: number, wallet: string, random: () => number): ChosenLine[] | null {
    const oldest = this.#left + this.#lines.length + LEAVING_LINES - HELD_LINES;
    const open = this.#lines.filter((line) => line.seq >= oldest && !line.picks.has(wallet) && marksOn(line) < READERS_PER_LINE);
    const chosen = open.filter((line) => line.picks.size > 0).slice(0, count);
    const unread = open.filter((line) => line.picks.size === 0);
    while (chosen.length < count && unread.length) chosen.push(...unread.splice(Math.floor(random() * unread.length), 1));
    if (chosen.length < count) return null;
    return chosen.sort((a, b) => a.seq - b.seq).map(({ id, entry }) => ({ id, n: entry.n }));
  }

  shown(ids: string[]): DealtLine[] {
    return ids.flatMap((id) => {
      const line = this.#byId.get(id);
      return line ? this.#show(line) : [];
    });
  }

  #dropOldest(): void {
    const gone = this.#lines.shift();
    if (gone) this.#byId.delete(gone.id);
    this.#left += 1;
  }

  #show(held: HeldLine): DealtLine {
    const { n, chapter, who, kind, question, line, raw } = held.entry;
    const exact = withoutQuotesAndEnd(raw) === withoutQuotesAndEnd(line) ? undefined : raw;
    return { n, chapter, who, name: this.#nameOf(held.entry), kind, question, line, exact, before: this.#before(held) };
  }

  #before({ seq, entry }: HeldLine): LineBefore[] {
    const at = seq - this.#left;
    const near = this.#lines.slice(Math.max(0, at - LINES_BEFORE), at).map((line) => line.entry);
    const opening = near.findLastIndex((earlier) => earlier.chapter !== entry.chapter);
    return near.slice(opening + 1).map((earlier) => ({ who: earlier.who, name: this.#nameOf(earlier), kind: earlier.kind, line: earlier.line }));
  }

  #nameOf({ who, name }: StoryLine): string {
    return name || (this.#cast.find((member) => member.id === who)?.name ?? who);
  }
}
