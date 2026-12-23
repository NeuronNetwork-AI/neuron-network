import { characterFrom, isSameCharacter, NAME_MAX, NAME_MIN, TRAITS, TYPES } from "./character.ts";
import type { Character, CharacterSheet, WantedCharacter } from "./character.ts";
import { ProfileError } from "./refusals.ts";

const MINUTE_MS = 60_000;
const WAIT_WHEN_FULL_SECS = 300;
const DONE_SAVED = 200;
const LIMITS = {
  againMs: 10 * MINUTE_MS,
  waitingMax: 300,
  busyAt: 10,
  tries: 2,
  doneKept: 2000,
  room: 3,
  stayMax: 24,
  linesKept: 6,
};

type GuestLimits = typeof LIMITS;
type Guest = { wallet: string; by: string | null; at: string } & Character;
export type StoryLine = { n: number; who: string | null; line: string };
export type WrittenLine = { n: number; who?: string | null; line: string };
type EndedWelcome = { wallet: string; name: string; about: string; lines: StoryLine[]; ended: string };
type LeftStory = EndedWelcome & { said: number; why: "changed" | "full" };
type SaidLine = { wallet: string; name: string; n: number; line: string };
type WelcomeStep = "arrives" | "speaks" | "answered";
export type GuestTurn = { guest: Guest; step: WelcomeStep; again: boolean };
export type GuestInStory = { guest: Guest; since: string; played: number | null; plays: number; said: number; lines: StoryLine[] };
export type ListedGuest = { name: string; about: string; by: string | null; wallet: string; lines: number; playing: boolean; arriving?: true };
export type GuestStatus =
  | { state: "waiting"; ahead: number; turns: number }
  | { state: "now"; lines: StoryLine[]; staying?: true }
  | { state: "idle"; last: LeftStory | null; again: number };
export type GuestOptions = { nameMin: number; nameMax: number; traits: readonly string[]; types: readonly string[]; loves: string[]; againSecs: number };

type Welcome = { guest: Guest; step: WelcomeStep; tries: number; chapter: number; lines: StoryLine[] };
type Round = { chapter: number; wallets: string[] };
export type SavedGuests = {
  pending?: Guest[] | null;
  visit?: Welcome | null;
  present?: (Pick<GuestInStory, "guest" | "since"> & Partial<GuestInStory>)[] | null;
  round?: Round | null;
  done?: LeftStory[] | null;
  sent?: number | null;
};
type BroughtBack = { wallet: string; character: Character; by: string | null; since: string };
type GuestsParts = {
  castNames: string[];
  loves: string[];
  limits?: Partial<GuestLimits>;
  now: () => number;
  onWelcomed: (welcome: EndedWelcome) => void;
  onSaid: (line: SaidLine) => void;
  onLeft: (left: LeftStory) => void;
};

const waitWords = (secs: number): string => (secs <= 60 ? "a minute" : `${Math.ceil(secs / 60)} minutes`);
const isWhole = (guest: Guest | null | undefined): guest is Guest => typeof guest?.wallet === "string" && typeof guest.name === "string";
const listOf = <Kept>(saved: Kept[] | null | undefined): Kept[] => (Array.isArray(saved) ? saved.filter((kept) => kept !== null) : []);
const linesBy = (lines: StoryLine[], name: string): number => lines.filter(({ who }) => who === name).length;

function longestSincePlayed(a: GuestInStory, b: GuestInStory): number {
  const [playedA, playedB] = [a.played ?? -Infinity, b.played ?? -Infinity];
  return playedA === playedB ? a.plays - b.plays : playedA - playedB;
}

export class Guests {
  readonly #parts: GuestsParts;
  readonly #limits: GuestLimits;
  #pending: Guest[] = [];
  #visit: Welcome | null = null;
  #present: GuestInStory[] = [];
  #round: Round | null = null;
  #chapterNow: number | null = null;
  #done = new Map<string, LeftStory>();
  #sent = 0;

  constructor(parts: GuestsParts) {
    this.#parts = parts;
    this.#limits = { ...LIMITS, ...parts.limits };
  }

  get waiting(): number {
    return this.#pending.length;
  }

  get counts(): { waiting: number; staying: number; sent: number } {
    return { waiting: this.waiting, staying: this.#present.length, sent: this.#sent };
  }

  get options(): GuestOptions {
    return { nameMin: NAME_MIN, nameMax: NAME_MAX, traits: TRAITS, types: TYPES, loves: this.#parts.loves, againSecs: Math.round(this.#limits.againMs / 1000) };
  }

  characterFrom(wanted: WantedCharacter): Character {
    return characterFrom(wanted, this.#parts);
  }

  staying(wallet: string): GuestInStory | null {
    return this.#present.find(({ guest }) => guest.wallet === wallet) ?? null;
  }

  checkJoin(wallet: string, character: CharacterSheet): void {
    if (this.#isOnItsWay(wallet)) throw new ProfileError("busy", "Your character is already on its way into the story.");
    if (this.#everyone().some((guest) => guest.wallet !== wallet && guest.name === character.name)) throw new ProfileError("taken", `Another reader's ${character.name} is in the story. Give yours another name.`);
    const here = this.staying(wallet);
    if (here && isSameCharacter(here.guest, character)) throw new ProfileError("in", `${here.guest.name} is in the story already.`);
    if (!here) this.#checkRoomFor(wallet);
  }

  join(wallet: string, character: Character, by: string | null): void {
    this.checkJoin(wallet, character);
    this.leave(wallet, "changed");
    this.#pending.push({ wallet, by, ...character, at: this.#nowText() });
    this.#sent += 1;
  }

  profileChanged(wallet: string, character: CharacterSheet, by: string | null): void {
    const here = this.staying(wallet);
    if (!here) return;
    if (isSameCharacter(here.guest, character)) here.guest.by = by;
    else this.leave(wallet, "changed");
  }

  status(wallet: string): GuestStatus {
    const ahead = this.#pending.findIndex((guest) => guest.wallet === wallet);
    if (ahead >= 0) return { state: "waiting", ahead: ahead + (this.#visit ? 1 : 0), turns: this.#turnsBefore(ahead) };
    if (this.#visit?.guest.wallet === wallet) return { state: "now", lines: this.#visit.lines };
    const here = this.staying(wallet);
    if (here) return { state: "now", staying: true, lines: here.lines };
    return { state: "idle", last: this.#done.get(wallet) ?? null, again: this.#againIn(wallet) };
  }

  turn(chapter: number): GuestTurn | null {
    this.#chapterNow = chapter;
    this.#visit ??= this.#nextWelcome(chapter);
    if (!this.#visit) return null;
    const { guest, step, chapter: cameIn } = this.#visit;
    return { guest, step, again: step !== "arrives" && cameIn !== chapter };
  }

  wrote({ n, who = null, line }: WrittenLine): void {
    if (!this.#visit) return;
    this.#visit.lines.push({ n, who, line });
    this.#advance(this.#visit);
  }

  passed(): void {
    const visit = this.#visit;
    if (!visit) return;
    visit.tries += 1;
    if (visit.step === "answered" || visit.tries >= this.#limits.tries) this.#advance(visit);
  }

  bringBack({ wallet, character, by, since }: BroughtBack): boolean {
    if (this.#everyone().some((guest) => guest.wallet === wallet)) return false;
    this.#present.push({ guest: { wallet, by, ...character, at: since }, since, played: null, plays: 0, said: 0, lines: [] });
    this.#done.delete(wallet);
    this.#letOldestGo();
    return true;
  }

  leave(wallet: string, why: LeftStory["why"]): void {
    const here = this.staying(wallet);
    if (!here) return;
    this.#present = this.#present.filter((one) => one !== here);
    if (this.#round) this.#round.wallets = this.#round.wallets.filter((playing) => playing !== wallet);
    const left = { wallet, name: here.guest.name, about: here.guest.about, lines: here.lines, said: here.said, ended: this.#nowText(), why };
    this.#remember(left);
    this.#parts.onLeft(left);
  }

  playing(chapter: number): GuestInStory[] {
    if (this.#round?.chapter !== chapter) this.#round = this.#newRound(chapter);
    return this.#round.wallets.flatMap((wallet) => this.staying(wallet) ?? []);
  }

  noteLine(wallet: string, { n, who = null, line }: WrittenLine): void {
    const here = this.staying(wallet);
    if (!here) return;
    here.lines.push({ n, who, line });
    here.lines.splice(0, here.lines.length - this.#limits.linesKept);
    if (who !== here.guest.name) return;
    here.said += 1;
    this.#parts.onSaid({ wallet, name: here.guest.name, n, line });
  }

  saidOf(wallet: string): number {
    const here = this.staying(wallet);
    if (here) return here.said;
    return this.#visit?.guest.wallet === wallet ? linesBy(this.#visit.lines, this.#visit.guest.name) : 0;
  }

  listing(): ListedGuest[] {
    const listed = ({ name, about, by, wallet }: Guest) => ({ name, about, by, wallet, lines: this.saidOf(wallet) });
    const staying = this.#present.map(({ guest }) => ({ ...listed(guest), playing: this.#round?.wallets.includes(guest.wallet) ?? false }));
    return this.#visit ? [...staying, { ...listed(this.#visit.guest), playing: true, arriving: true }] : staying;
  }

  toJSON(): SavedGuests {
    return { pending: this.#pending, visit: this.#visit, present: this.#present, round: this.#round, done: [...this.#done.values()].slice(-DONE_SAVED), sent: this.#sent };
  }

  restore({ pending, visit, present, round, done, sent }: SavedGuests): void {
    const cutShort = isWhole(visit?.guest) ? [visit.guest] : [];
    this.#pending = [...cutShort, ...listOf(pending).filter(isWhole)];
    this.#present = listOf(present).filter(({ guest }) => isWhole(guest)).map((saved) => ({ said: 0, lines: [], played: null, plays: 0, ...saved }));
    this.#round = Array.isArray(round?.wallets) ? round : null;
    this.#done = new Map(listOf(done).filter(({ wallet }) => wallet).map((left) => [left.wallet, left]));
    this.#sent = sent ?? 0;
  }

  #nowText(): string {
    return new Date(this.#parts.now()).toISOString();
  }

  #everyone(): Guest[] {
    return [...this.#present.map(({ guest }) => guest), ...(this.#visit ? [this.#visit.guest] : []), ...this.#pending];
  }

  #isOnItsWay(wallet: string): boolean {
    return this.#visit?.guest.wallet === wallet || this.#pending.some((guest) => guest.wallet === wallet);
  }

  #checkRoomFor(wallet: string): void {
    const again = this.#againIn(wallet);
    if (again > 0) throw new ProfileError("wait", `Your character can come back in ${waitWords(again)}.`, again);
    if (this.waiting >= this.#limits.waitingMax) throw new ProfileError("full", "A lot of characters are waiting. Try again in a few minutes.", WAIT_WHEN_FULL_SECS);
  }

  #againIn(wallet: string): number {
    const last = this.#done.get(wallet);
    if (!last || last.why === "changed") return 0;
    return Math.max(0, Math.ceil((Date.parse(last.ended) + this.#limits.againMs - this.#parts.now()) / 1000));
  }

  get #isBusy(): boolean {
    return this.waiting >= this.#limits.busyAt;
  }

  #turnsBefore(ahead: number): number {
    const turnsEach = this.#isBusy ? 2 : 3;
    const turnsDone = { arrives: 0, speaks: 1, answered: 2 };
    const turnsLeft = this.#visit ? Math.max(1, turnsEach - turnsDone[this.#visit.step]) : 0;
    return turnsLeft + ahead * turnsEach;
  }

  #nextWelcome(chapter: number): Welcome | null {
    const guest = this.#pending.shift();
    return guest ? { guest, step: "arrives", tries: 0, chapter, lines: [] } : null;
  }

  #advance(visit: Welcome): void {
    visit.tries = 0;
    if (visit.step === "arrives") visit.step = "speaks";
    else if (visit.step === "speaks" && !this.#isBusy && linesBy(visit.lines, visit.guest.name) > 0) visit.step = "answered";
    else this.#endWelcome(visit);
  }

  #endWelcome({ guest, lines, chapter: cameIn }: Welcome): void {
    this.#visit = null;
    const ended = this.#nowText();
    this.#parts.onWelcomed({ wallet: guest.wallet, name: guest.name, about: guest.about, lines, ended });
    const chapter = this.#chapterNow ?? cameIn;
    const playsInTheNextChapterToo = { played: chapter - 1, plays: 0 };
    this.#present.push({ guest, since: ended, ...playsInTheNextChapterToo, said: linesBy(lines, guest.name), lines: lines.slice(-this.#limits.linesKept) });
    if (this.#round?.chapter === chapter) this.#round.wallets.push(guest.wallet);
    this.#letOldestGo();
  }

  #letOldestGo(): void {
    const tooMany = Math.max(0, this.#present.length - this.#limits.stayMax);
    for (const { guest } of this.#present.slice(0, tooMany)) this.leave(guest.wallet, "full");
  }

  #remember(left: LeftStory): void {
    this.#done.delete(left.wallet);
    this.#done.set(left.wallet, left);
    const [oldest] = this.#done.keys();
    if (oldest !== undefined && this.#done.size > this.#limits.doneKept) this.#done.delete(oldest);
  }

  #newRound(chapter: number): Round {
    const next = this.#present.toSorted(longestSincePlayed).slice(0, this.#limits.room);
    for (const guest of next) {
      guest.played = chapter;
      guest.plays += 1;
    }
    return { chapter, wallets: next.map(({ guest }) => guest.wallet) };
  }
}
