// Readers' profiles.
//
// A reader who connects a Solana wallet on the site has a profile, named by the wallet's
// address: a display name if they choose one, one character of their own (guests.ts), and
// what the wallet has done here: the lines its character said in the story (at its welcome,
// and since then while it stays), the questions it asked the cast (apps/api/story) and the lines it
// marked (apps/api/picks).
//
// The wallet signs its profile as a message, which costs nothing and moves no funds. The same
// message says whether to send the character into the story, so making a character and
// sending it in is one signature, and so is sending it in again later. The terminal checks
// the signature here and keeps every signed profile in a log beside the story (profiles-log.ts),
// each entry naming the hash of the one before. A line of that log proves on its own that the
// wallet chose it: the message, the signature and the address are all anyone needs.
//
// A display name is shown on our pages and never goes to the model. The character's name
// does, which is why it is held to the narrower rules in guests.ts.

import crypto from "node:crypto";
import { blocked, undisguise } from "../moderation/index.ts";
import { verifySignature, walletBytes } from "../signatures/index.ts";
import { aboutOf, GuestError, NAME_MAX, NAME_MIN, NAME_STEMS, TRAITS, TYPES } from "./guests.ts";
import type { Character, CharacterSheet, Guests, StoryLine } from "./guests.ts";

export type ProfileMessage = { name: string | null; character: CharacterSheet; visit: boolean; wallet: string; chain: string; time: string };
type Wanted = { wallet: string; name: string | null; character: Character; visit: boolean };
export type SheetInput = { wallet?: unknown; name?: unknown; character?: unknown; visit?: unknown };
export type SignedInput = { message?: unknown; signature?: unknown };
export type SignedProfile = { type: "profile"; id: string; wallet: string; name: string | null; character: CharacterSheet; visit: boolean; chain: string; message: string; signature: string };
type KeptProfile = { wallet: string; name?: string | null; character: CharacterSheet; signature?: string };
export type ProfileLine = StoryLine & { at: string | null };
export type SharedVisit = { n: number; name: string; about: string | null; lines: StoryLine[]; at: string | null };
type VisitNoted = { wallet: string; name: string; about?: string | null; lines?: StoryLine[]; ended?: string | null };
type LineNoted = { wallet: string; name: string; n: number; line: string; at?: string | null };
type Profile = { wallet: string; name: string | null; character: Character | null; since: string; changed: string; visits: number; said: number; lines: ProfileLine[]; kept: SharedVisit[] };
export type Question = { id: string; to: string; text: string; at: string; n?: number; line?: string };
type Acts = { asked: number; answered: number; questions: Question[]; sheets: number; marked: number };
export type AskNoted =
  | { type: "asked"; wallet: string; id: string; to: string; text: string; at?: string }
  | { type: "answered"; wallet: string; id: string; n: number; line: string }
  | { type: "unanswered"; wallet: string; id: string };
export type LoggedEntry = ({ type: "profile"; at?: string } & KeptProfile) | ({ type: "visit" } & VisitNoted) | ({ type: "said" } & LineNoted) | { type: "left"; wallet: string };
export type ProfileShown = {
  wallet: string;
  name: string | null;
  since: string | null;
  character: Character | null;
  visits: number;
  said: number;
  lines: ProfileLine[];
  questions: { asked: number; answered: number; recent: Question[] };
  picks: { sheets: number; marked: number };
};
type ProfileLimits = typeof DEFAULT_LIMITS;

export const DISPLAY_MIN = 2;
export const DISPLAY_MAX = 20;
const HEADER = "Neuron Network: my profile";
const FOOTER = "Signing this costs nothing and moves no funds. Your profile and wallet address are public.";
// A display name can't pass for ours, or for one of the story's own voices.
const RESERVED = ["neuron", "official", "admin", "support", "staff", "moderator", "narrator"];

/** Something wrong with a profile, worded for the person who sent it. `code` is for the page. */
export class ProfileError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryIn: number | undefined;

  constructor(code: string, message: string, extra: { status?: number; retryIn?: number | undefined } = {}) {
    super(message);
    this.code = code;
    this.status = extra.status || 400;
    this.retryIn = extra.retryIn;
  }
}
/** Runs `fn`, turning what the character or the line turns down into a ProfileError. */
function guarded<Result>(fn: () => Result): Result {
  try {
    return fn();
  } catch (e) {
    if (e instanceof GuestError) throw new ProfileError(e.code, e.message, { status: e.status, retryIn: e.retryIn });
    throw e;
  }
}

/** The display name as it will be shown, or null for none. Throws a ProfileError when it's
 *  too short or long, uses anything but letters, digits and single spaces, hyphens or
 *  underscores, could pass for ours, or holds a word the site won't show. */
const fieldsOf = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? { ...value } : {});

export function cleanDisplay(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const ask = `A display name is ${DISPLAY_MIN} to ${DISPLAY_MAX} letters or numbers.`;
  if (typeof raw !== "string") throw new ProfileError("display", ask);
  const name = raw.replace(/\s+/g, " ").trim();
  if (!name) return null;
  if (name.length < DISPLAY_MIN || name.length > DISPLAY_MAX) throw new ProfileError("display", ask);
  if (!/^[A-Za-z0-9]+(?:[ _-][A-Za-z0-9]+)*$/.test(name)) throw new ProfileError("display", "Use letters and numbers, with single spaces, hyphens or underscores between them.");
  // Looked at with the usual stand-ins put back ("neur0n"), as words and run together.
  const low = undisguise(name);
  const joined = low.replace(/[ _-]/g, "");
  if (RESERVED.some((r) => joined.includes(r)) || blocked(low) || blocked(joined) || NAME_STEMS.some((s) => joined.includes(s))) throw new ProfileError("blocked", "That name can't be used here. Try another one.");
  return name;
}

// ---- the message a wallet signs --------------------------------------------------------------
// Plain text, so the wallet shows the reader exactly what they're signing. `chain` is the
// chain's genesis blockhash: a profile signed for this chain can't be replayed on another.

export function buildMessage({ name, character, visit, wallet, chain, time }: ProfileMessage): string {
  const named = name ? `Name: ${name}\n` : "";
  return `${HEADER}\n\n${named}Character: ${character.name}, ${aboutOf(character)}\nSend it into the story: ${visit ? "yes" : "no"}\n\nWallet: ${wallet}\nChain: ${chain}\nTime: ${time}\n\n${FOOTER}`;
}

const B58 = "[1-9A-HJ-NP-Za-km-z]{32,44}";
const MESSAGE = new RegExp(
  `^${HEADER}\\n\\n(?:Name: ([A-Za-z0-9 _-]{${DISPLAY_MIN},${DISPLAY_MAX}})\\n)?Character: ([A-Z][a-z]{${NAME_MIN - 1},${NAME_MAX - 1}}), a (${TRAITS.join("|")}) (${TYPES.join("|")}) who loves ([a-z ]{1,24})\\nSend it into the story: (yes|no)\\n\\nWallet: (${B58})\\nChain: (${B58})\\nTime: (\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z)\\n\\n${FOOTER.replace(/\./g, "\\.")}$`
);

/** The fields of a message made by `buildMessage`, or null if it isn't exactly one. */
export function parseMessage(message: unknown): ProfileMessage | null {
  const m = typeof message === "string" ? MESSAGE.exec(message) : null;
  if (!m) return null;
  const [, display, name = "", trait = "", type = "", love = "", visit, wallet = "", chain = "", time = ""] = m;
  const out = { name: display || null, character: { name, trait, type, love }, visit: visit === "yes", wallet, chain, time };
  return buildMessage(out) === message ? out : null;
}

const DEFAULT_LIMITS = {
  changeEveryMs: 60_000, // a wallet's next change to its profile, when it isn't sending its character in
  clientPer10Min: 6, // signed profiles from one address on the network in ten minutes
  clientPerDay: 40, // and in a day
  freshMs: 5 * 60_000, // how old a signed message may be
  aheadMs: 60_000, // and how far ahead of our clock
  linesKept: 20, // lines from a character's visits shown on its profile
  visitsKept: 8, // a character's latest visits, each whole, for the picture of one (card.ts)
  questionsKept: 10, // a wallet's latest questions shown on its profile
};
const DAY = 24 * 3600_000;
const sameCharacter = (a: CharacterSheet | null, b: CharacterSheet | null): boolean => Boolean(a && b && a.name === b.name && a.trait === b.trait && a.type === b.type && a.love === b.love);

export class Profiles {
  readonly line: Guests;
  chain: string;
  readonly limits: ProfileLimits;
  readonly now: () => number;
  readonly byWallet: Map<string, Profile>;
  readonly names: Map<string, string>;
  readonly acts: Map<string, Acts>;
  seen: Set<string>;
  readonly byClient: Map<string, number[]>;
  readonly lastChange: Map<string, number>;

  /** `line`: the line of characters (a Guests). `chain`: the chain's genesis blockhash. */
  constructor({ line, chain, limits = {}, now = Date.now }: { line: Guests; chain: string; limits?: Partial<ProfileLimits>; now?: () => number }) {
    this.line = line;
    this.chain = chain;
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    this.now = now;
    this.byWallet = new Map(); // wallet -> { wallet, name, character, since, changed, visits, said, lines }
    this.names = new Map(); // a display name, lowercase -> the wallet that has it
    this.acts = new Map(); // wallet -> { asked, answered, questions, sheets, marked }
    this.seen = new Set(); // signatures taken, so one can't be sent twice
    this.byClient = new Map(); // client -> times of its signed profiles, within a day
    this.lastChange = new Map(); // wallet -> when its profile last changed
  }

  get count(): number {
    return this.byWallet.size;
  }

  /** What the page needs to know about profiles. */
  options(): { displayMin: number; displayMax: number; count: number } {
    return { displayMin: DISPLAY_MIN, displayMax: DISPLAY_MAX, count: this.count };
  }

  /** Everything `sheet` asks for, checked: { wallet, name, character, visit }. */
  wanted({ wallet, name, character, visit }: SheetInput = {}): Wanted {
    if (typeof wallet !== "string" || !walletBytes(wallet)) throw new ProfileError("wallet", "That isn't a Solana wallet address.");
    const display = cleanDisplay(name);
    if (display && (this.names.get(display.toLowerCase()) || wallet) !== wallet) throw new ProfileError("taken", `${display} is another reader's name. Pick another one.`);
    const ch = guarded(() => this.line.character(fieldsOf(character)));
    return { wallet, name: display, character: ch, visit: Boolean(visit) };
  }

  /** Throws if `wallet` (sending from `client`) can't save this right now. */
  checkLimits(want: Wanted, client: string): number[] {
    const now = this.now();
    const have = this.byWallet.get(want.wallet);
    if (want.visit) guarded(() => this.line.checkJoin(want.wallet, want.character));
    else {
      if (have && have.name === want.name && sameCharacter(have.character, want.character)) throw new ProfileError("same", "That is your profile already.");
      const last = this.lastChange.get(want.wallet);
      if (last && now - last < this.limits.changeEveryMs) throw new ProfileError("wait", "You changed your profile a moment ago. Try again in a minute.", { status: 429, retryIn: Math.ceil((this.limits.changeEveryMs - (now - last)) / 1000) });
    }
    const mine = (this.byClient.get(client) || []).filter((t) => now - t < DAY);
    this.byClient.set(client, mine);
    if (mine.filter((t) => now - t < 600_000).length >= this.limits.clientPer10Min) throw new ProfileError("rate", "That's a lot from one place. Try again in a few minutes.", { status: 429, retryIn: 600 });
    if (mine.length >= this.limits.clientPerDay) throw new ProfileError("rate", "That's a lot from one place today. Come back tomorrow.", { status: 429 });
    return mine;
  }

  /** Step one: the message for the wallet to sign. Everything is checked here first, so a
   *  reader isn't asked to sign a profile that would be turned down. */
  prepare(sheet: SheetInput, client = "?"): string {
    const want = this.wanted(sheet);
    this.checkLimits(want, client);
    return buildMessage({ ...want, chain: this.chain, time: new Date(this.now()).toISOString() });
  }

  /** Step two: the signed message. Checks it all again (nothing from step one is remembered)
   *  and returns the profile as the log keeps it. It counts once `apply` is given it. */
  check({ message, signature }: SignedInput = {}, client = "?"): SignedProfile {
    const m = parseMessage(message);
    if (!m || typeof message !== "string") throw new ProfileError("message", "That isn't a profile this page made. Send it again.");
    if (m.chain !== this.chain) throw new ProfileError("chain", "That was signed for another chain. Send it again.");
    const want = this.wanted(m);
    if (want.name !== m.name || want.character.name !== m.character.name) throw new ProfileError("message", "That isn't a profile this page made. Send it again.");
    const now = this.now();
    const at = Date.parse(m.time);
    if (!(at >= now - this.limits.freshMs && at <= now + this.limits.aheadMs)) throw new ProfileError("stale", "That took too long to sign. Send it again.");
    if (typeof signature !== "string" || !verifySignature(message, signature, m.wallet)) throw new ProfileError("signature", "The signature doesn't match the wallet.");
    if (this.seen.has(signature)) throw new ProfileError("again", "That was already sent.");
    this.checkLimits(want, client).push(now);
    if (this.byClient.size > 20_000) for (const [k, v] of this.byClient) if (!v.some((t) => now - t < DAY)) this.byClient.delete(k);
    const { name, trait, type, love } = want.character;
    return {
      type: "profile",
      id: crypto.createHash("sha256").update(signature).digest("base64url").slice(0, 12),
      wallet: m.wallet,
      name: want.name,
      character: { name, trait, type, love },
      visit: want.visit,
      chain: m.chain,
      message,
      signature,
    };
  }

  /** A signed profile takes effect: one `check` returned, or one read back from the log
   *  (`at`: when it was written). Returns the wallet's profile. */
  apply(entry: KeptProfile, at: string | null = null): Profile & { character: Character } {
    const when = at || new Date(this.now()).toISOString();
    let p = this.byWallet.get(entry.wallet);
    if (!p) {
      p = { wallet: entry.wallet, name: null, character: null, since: when, changed: when, visits: 0, said: 0, lines: [], kept: [] };
      this.byWallet.set(entry.wallet, p);
    }
    const name = entry.name || null;
    // A name another wallet took first stays theirs (the log is read back in order).
    const free = !name || (this.names.get(name.toLowerCase()) || entry.wallet) === entry.wallet;
    if (free && name !== p.name) {
      if (p.name) this.names.delete(p.name.toLowerCase());
      if (name) this.names.set(name.toLowerCase(), entry.wallet);
      p.name = name;
    }
    const character = { ...entry.character, about: aboutOf(entry.character) };
    p.character = character;
    p.changed = when;
    this.lastChange.set(entry.wallet, Date.parse(when) || this.now());
    if (entry.signature) {
      this.seen.add(entry.signature);
      if (this.seen.size > 20_000) this.seen = new Set([...this.seen].slice(-10_000));
    }
    return Object.assign(p, { character });
  }

  // ---- what a wallet has done ------------------------------------------------------------

  /** A visit of a wallet's character is over: { wallet, name, about, lines: [{ n, who, line }], ended }. */
  noteVisit({ wallet, name, about = null, lines = [], ended = null }: VisitNoted): void {
    const p = this.byWallet.get(wallet);
    if (!p) return;
    p.visits += 1;
    p.said += lines.filter((l) => l.who === name).length;
    for (const l of lines) p.lines.push({ n: l.n, who: l.who, line: l.line, at: ended });
    if (p.lines.length > this.limits.linesKept) p.lines = p.lines.slice(-this.limits.linesKept);
    // The visit as it was: the character may be changed afterwards, and a picture of this
    // visit still shows who came in.
    const [first] = lines;
    if (first) {
      p.kept.push({ n: first.n, name, about: about || (p.character && p.character.name === name ? p.character.about : null), lines: lines.map((l) => ({ n: l.n, who: l.who, line: l.line })), at: ended });
      if (p.kept.length > this.limits.visitsKept) p.kept.shift();
    }
  }

  /** A line a wallet's character said while it stayed in the story, after its welcome:
   *  { wallet, name, n, line, at }, where `at` is when its chapter began (a chapter's lines show
   *  together on the profile). */
  noteSaid({ wallet, name, n, line, at = null }: LineNoted): void {
    const p = this.byWallet.get(wallet);
    if (!p || typeof line !== "string") return;
    p.said += 1;
    p.lines.push({ n, who: name, line, at });
    if (p.lines.length > this.limits.linesKept) p.lines = p.lines.slice(-this.limits.linesKept);
  }

  /** The visit of `wallet`'s character that holds turn `n` (its latest visit without one), as
   *  it was: { n, name, about, lines, at }, where `n` is the turn of its first line. Null if
   *  the wallet has no such visit among its latest. */
  visitAt(wallet: string, n: number | null = null): SharedVisit | null {
    const p = this.byWallet.get(wallet);
    if (!p || !p.kept.length) return null;
    if (n === null) return p.kept.at(-1) ?? null;
    return p.kept.find((v) => v.lines.some((l) => l.n === n)) || null;
  }

  actsOf(wallet: string): Acts {
    let a = this.acts.get(wallet);
    if (!a) {
      a = { asked: 0, answered: 0, questions: [], sheets: 0, marked: 0 };
      this.acts.set(wallet, a);
    }
    return a;
  }

  /** An entry of the questions' log: a wallet asked, or its question was answered. */
  noteAsk(e: AskNoted | null): void {
    if (!e || typeof e.wallet !== "string") return;
    if (e.type === "asked") {
      const a = this.actsOf(e.wallet);
      a.asked += 1;
      a.questions.push({ id: e.id, to: e.to, text: e.text, at: e.at || new Date(this.now()).toISOString() });
      if (a.questions.length > this.limits.questionsKept) a.questions.shift();
    } else if (e.type === "answered") {
      const a = this.actsOf(e.wallet);
      a.answered += 1;
      const q = a.questions.find((x) => x.id === e.id);
      if (q) Object.assign(q, { n: e.n, line: e.line });
    }
  }

  /** A sheet of picks a wallet signed: [{ pick }] ("not sure" isn't a mark). */
  notePicks(wallet: unknown, lines: ({ pick?: unknown } | null)[] = []): void {
    if (typeof wallet !== "string") return;
    const a = this.actsOf(wallet);
    a.sheets += 1;
    a.marked += lines.filter((l) => l && l.pick !== "not sure").length;
  }

  /** An entry of the profiles' log, read back at the start. */
  addLogged(e: LoggedEntry | null): void {
    if (!e || typeof e.wallet !== "string") return;
    if (e.type === "profile" && e.character) this.apply(e, e.at);
    else if (e.type === "visit") this.noteVisit(e);
    else if (e.type === "said") this.noteSaid(e);
  }

  /** A wallet's profile as the pages show it, or null for a wallet that has done nothing here. */
  get(wallet: string): ProfileShown | null {
    const p = this.byWallet.get(wallet);
    return p || this.acts.has(wallet) ? this.shown(wallet, p) : null;
  }

  shown(wallet: string, p: Profile | undefined): ProfileShown {
    const a = this.acts.get(wallet);
    return {
      wallet,
      name: p ? p.name : null,
      since: p ? p.since : null,
      character: p ? p.character : null,
      visits: p ? p.visits : 0,
      said: p ? p.said : 0,
      lines: p ? p.lines : [],
      questions: { asked: a ? a.asked : 0, answered: a ? a.answered : 0, recent: a ? a.questions : [] },
      picks: { sheets: a ? a.sheets : 0, marked: a ? a.marked : 0 },
    };
  }
}
