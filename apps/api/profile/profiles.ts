import crypto from "node:crypto";
import { verifySignature, walletBytes } from "../signatures/index.ts";
import { Activity } from "./activity.ts";
import type { ActivityShown } from "./activity.ts";
import { aboutOf, isSameCharacter, sheetOf } from "./character.ts";
import type { Character, CharacterSheet } from "./character.ts";
import { DISPLAY_MAX, DISPLAY_MIN, displayNameFrom } from "./display-name.ts";
import type { Guests, StoryLine } from "./guests.ts";
import { buildMessage, parseMessage } from "./message.ts";
import { ProfileError } from "./refusals.ts";

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const CLIENTS_BEFORE_CLEANING = 20_000;
const SIGNATURES_BEFORE_CLEANING = 20_000;
const SIGNATURES_KEPT = 10_000;
const ID_CHARS = 12;
const LIMITS = {
  changeEveryMs: MINUTE_MS,
  clientWindowMs: 10 * MINUTE_MS,
  clientPerWindow: 6,
  clientPerDay: 40,
  freshMs: 5 * MINUTE_MS,
  aheadMs: MINUTE_MS,
  linesKept: 20,
  visitsKept: 8,
};

export type ProfileLimits = typeof LIMITS;
export type SheetInput = { wallet?: unknown; name?: unknown; character?: unknown; visit?: unknown };
export type SignedInput = { message?: unknown; signature?: unknown };
export type SignedProfile = { type: "profile"; id: string; wallet: string; name: string | null; character: CharacterSheet; visit: boolean; chain: string; message: string; signature: string };
export type LoggedProfile = Pick<SignedProfile, "wallet" | "name" | "character" | "signature">;
export type VisitNoted = { wallet: string; name: string; about?: string | null; lines: StoryLine[]; ended?: string | null };
export type LineNoted = { wallet: string; name: string; n: number; line: string; at?: string | null };
export type ProfileLine = StoryLine & { at: string | null };
export type VisitKept = { n: number; name: string; about: string | null; lines: StoryLine[] };
export type ProfileShown = { wallet: string; name: string | null; since: string | null; character: Character | null; visits: number; said: number; lines: ProfileLine[] } & ActivityShown;

type Wanted = { wallet: string; name: string | null; character: Character; visit: boolean };
type Profile = { name: string | null; character: Character; since: string; visits: number; said: number; lines: ProfileLine[]; kept: VisitKept[] };
type ProfilesParts = { guests: Pick<Guests, "characterFrom" | "checkJoin">; chain: string; limits?: Partial<ProfileLimits>; now: () => number };

const NOTHING_SIGNED = { name: null, since: null, character: null, visits: 0, said: 0, lines: [] };
const fieldsOf = (value: unknown): object => (typeof value === "object" && value !== null ? value : {});
const notFromThisPage = (): ProfileError => new ProfileError("message", "That isn't a profile this page made. Send it again.");

export class Profiles {
  chain: string;
  readonly activity: Activity;
  readonly #guests: ProfilesParts["guests"];
  readonly #limits: ProfileLimits;
  readonly #now: () => number;
  readonly #byWallet = new Map<string, Profile>();
  readonly #walletByName = new Map<string, string>();
  readonly #changedAt = new Map<string, number>();
  readonly #timesByClient = new Map<string, number[]>();
  #signatures = new Set<string>();

  constructor({ guests, chain, limits, now }: ProfilesParts) {
    this.chain = chain;
    this.activity = new Activity(now);
    this.#guests = guests;
    this.#limits = { ...LIMITS, ...limits };
    this.#now = now;
  }

  get options(): { displayMin: number; displayMax: number; count: number } {
    return { displayMin: DISPLAY_MIN, displayMax: DISPLAY_MAX, count: this.#byWallet.size };
  }

  prepare(sheet: SheetInput, client: string): string {
    const wanted = this.#wantedFrom(sheet);
    this.#checkLimits(wanted, client);
    return buildMessage({ ...wanted, chain: this.chain, time: new Date(this.#now()).toISOString() });
  }

  check({ message, signature }: SignedInput, client: string): SignedProfile {
    const said = parseMessage(message);
    if (!said || typeof message !== "string") throw notFromThisPage();
    if (said.chain !== this.chain) throw new ProfileError("chain", "That was signed for another chain. Send it again.");
    const wanted = this.#wantedFrom(said);
    if (wanted.name !== said.name || wanted.character.name !== said.character.name) throw notFromThisPage();
    this.#checkFresh(Date.parse(said.time));
    if (typeof signature !== "string" || !verifySignature(message, signature, said.wallet)) throw new ProfileError("signature", "The signature doesn't match the wallet.");
    if (this.#signatures.has(signature)) throw new ProfileError("again", "That was already sent.");
    this.#checkLimits(wanted, client);
    this.#countFor(client);
    const id = crypto.createHash("sha256").update(signature).digest("base64url").slice(0, ID_CHARS);
    return { type: "profile", id, wallet: said.wallet, name: wanted.name, character: sheetOf(wanted.character), visit: wanted.visit, chain: said.chain, message, signature };
  }

  apply({ wallet, name, character, signature }: LoggedProfile, at = new Date(this.#now()).toISOString()): Pick<Profile, "name" | "character"> {
    const described = { ...character, about: aboutOf(character) };
    const profile = this.#byWallet.get(wallet) ?? { name: null, character: described, since: at, visits: 0, said: 0, lines: [], kept: [] };
    profile.character = described;
    this.#byWallet.set(wallet, profile);
    if (!this.#isTaken(name, wallet)) this.#rename(wallet, profile, name);
    this.#changedAt.set(wallet, Date.parse(at));
    this.#rememberSignature(signature);
    return profile;
  }

  noteVisit({ wallet, name, about, lines, ended = null }: VisitNoted): void {
    const profile = this.#byWallet.get(wallet);
    if (!profile) return;
    profile.visits += 1;
    profile.said += lines.filter(({ who }) => who === name).length;
    this.#keepLines(profile, lines.map(({ n, who, line }) => ({ n, who, line, at: ended })));
    const [first] = lines;
    if (!first) return;
    const aboutNow = profile.character.name === name ? profile.character.about : null;
    profile.kept.push({ n: first.n, name, about: about || aboutNow, lines });
    if (profile.kept.length > this.#limits.visitsKept) profile.kept.shift();
  }

  noteSaid({ wallet, name, n, line, at = null }: LineNoted): void {
    const profile = this.#byWallet.get(wallet);
    if (!profile) return;
    profile.said += 1;
    this.#keepLines(profile, [{ n, who: name, line, at }]);
  }

  latestVisit(wallet: string): VisitKept | null {
    return this.#byWallet.get(wallet)?.kept.at(-1) ?? null;
  }

  visitAt(wallet: string, turn: number): VisitKept | null {
    return this.#byWallet.get(wallet)?.kept.find(({ lines }) => lines.some(({ n }) => n === turn)) ?? null;
  }

  get(wallet: string): ProfileShown | null {
    return this.#byWallet.has(wallet) || this.activity.has(wallet) ? this.shown(wallet) : null;
  }

  shown(wallet: string): ProfileShown {
    const { name, since, character, visits, said, lines } = this.#byWallet.get(wallet) ?? NOTHING_SIGNED;
    const { questions, picks } = this.activity.of(wallet);
    return { wallet, name, since, character, visits, said, lines, questions, picks };
  }

  #wantedFrom({ wallet, name, character, visit }: SheetInput): Wanted {
    if (typeof wallet !== "string" || !walletBytes(wallet)) throw new ProfileError("wallet", "That isn't a Solana wallet address.");
    const display = displayNameFrom(name);
    if (this.#isTaken(display, wallet)) throw new ProfileError("taken", `${display} is another reader's name. Pick another one.`);
    return { wallet, name: display, character: this.#guests.characterFrom(fieldsOf(character)), visit: Boolean(visit) };
  }

  #isTaken(name: string | null, wallet: string): boolean {
    return name !== null && (this.#walletByName.get(name.toLowerCase()) ?? wallet) !== wallet;
  }

  #rename(wallet: string, profile: Profile, name: string | null): void {
    if (profile.name) this.#walletByName.delete(profile.name.toLowerCase());
    if (name) this.#walletByName.set(name.toLowerCase(), wallet);
    profile.name = name;
  }

  #checkLimits(wanted: Wanted, client: string): void {
    if (wanted.visit) this.#guests.checkJoin(wanted.wallet, wanted.character);
    else this.#checkChange(wanted);
    const times = this.#timesToday(client);
    const windowStart = this.#now() - this.#limits.clientWindowMs;
    if (times.filter((time) => time > windowStart).length >= this.#limits.clientPerWindow) throw new ProfileError("rate", "That's a lot from one place. Try again in a few minutes.", this.#limits.clientWindowMs / 1000);
    if (times.length >= this.#limits.clientPerDay) throw new ProfileError("rate", "That's a lot from one place today. Come back tomorrow.");
  }

  #checkChange({ wallet, name, character }: Wanted): void {
    const profile = this.#byWallet.get(wallet);
    if (profile && profile.name === name && isSameCharacter(profile.character, character)) throw new ProfileError("same", "That is your profile already.");
    const waitMs = (this.#changedAt.get(wallet) ?? -Infinity) + this.#limits.changeEveryMs - this.#now();
    if (waitMs > 0) throw new ProfileError("wait", "You changed your profile a moment ago. Try again in a minute.", Math.ceil(waitMs / 1000));
  }

  #checkFresh(signedAt: number): void {
    const age = this.#now() - signedAt;
    if (!(age <= this.#limits.freshMs && age >= -this.#limits.aheadMs)) throw new ProfileError("stale", "That took too long to sign. Send it again.");
  }

  #timesToday(client: string): number[] {
    const dayStart = this.#now() - DAY_MS;
    return (this.#timesByClient.get(client) ?? []).filter((time) => time > dayStart);
  }

  #countFor(client: string): void {
    this.#timesByClient.set(client, [...this.#timesToday(client), this.#now()]);
    if (this.#timesByClient.size <= CLIENTS_BEFORE_CLEANING) return;
    for (const one of this.#timesByClient.keys()) if (!this.#timesToday(one).length) this.#timesByClient.delete(one);
  }

  #rememberSignature(signature: string): void {
    this.#signatures.add(signature);
    if (this.#signatures.size > SIGNATURES_BEFORE_CLEANING) this.#signatures = new Set([...this.#signatures].slice(-SIGNATURES_KEPT));
  }

  #keepLines(profile: Profile, lines: ProfileLine[]): void {
    profile.lines = [...profile.lines, ...lines].slice(-this.#limits.linesKept);
  }
}
