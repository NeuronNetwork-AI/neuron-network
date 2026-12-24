import crypto from "node:crypto";
import { verifySignature, walletBytes } from "../signatures/index.ts";
import { SHEET_LINES, buildMessage, isMark, isPick, parseMessage, sheetId } from "./message.ts";
import type { ReaderPick } from "./message.ts";
import { RecentTimes } from "./recent-times.ts";
import { PickError } from "./refusals.ts";
import { StoryLines } from "./story-lines.ts";
import type { CastMember, DealtLine, StoryEntry } from "./story-lines.ts";

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const SHEET_OPEN_MS = 30 * MINUTE_MS;
const SHEETS_OPEN = 500;
const SHEETS_PER_WALLET_A_DAY = 20;
const SHEETS_PER_CLIENT = 12;
const CLIENT_WINDOW_MS = 10 * MINUTE_MS;
const MESSAGE_FRESH_MS = 5 * MINUTE_MS;
const MESSAGE_AHEAD_MS = MINUTE_MS;
const SIGNATURES_BEFORE_CLEANING = 20_000;
const SIGNATURES_KEPT = 10_000;
const SHORT_ID_CHARS = 12;

export type DealInput = { wallet?: unknown };
export type PrepareInput = { wallet?: unknown; sheet?: unknown; picks?: unknown };
export type SubmitInput = { message?: unknown; signature?: unknown };

export type DealtSheet = { sheet: string; expires: string; lines: DealtLine[] };
export type PicksInfo = { size: number; sheets: number; picks: number; wallets: number };

export type SignedLine = { n: number; entry: string; pick: ReaderPick };
export type SignedSheet = { id: string; wallet: string; chain: string; sheet: string; dealt: string; lines: SignedLine[]; message: string; signature: string };
export type LoggedSheet = SignedSheet & { type: "picks"; at: string };
export type OpenSheet = { id: string; wallet: string; lines: string[]; ns: number[]; dealt: number };
export type SavedPicks = { open?: (OpenSheet | null)[] };

type PicksSetup = { cast: CastMember[]; chain: string; now: () => number; random: () => number };

const isWholeSheet = (sheet: OpenSheet | null): sheet is OpenSheet => Array.isArray(sheet?.lines) && sheet.lines.length === SHEET_LINES && sheetId(sheet.lines) === sheet.id;
const isWallet = (address: unknown): address is string => walletBytes(address) !== null;

function dayRefusal(oldest: number, now: number): PickError {
  const retryIn = Math.ceil((oldest + DAY_MS - now) / SECOND_MS);
  const hours = Math.ceil((retryIn * SECOND_MS) / HOUR_MS);
  return new PickError("day", { message: `You've read a lot of lines today. You can read more in ${hours === 1 ? "an hour" : `${hours} hours`}.`, retryIn });
}

function checkedPicks(picks: unknown): ReaderPick[] {
  if (!Array.isArray(picks) || picks.length !== SHEET_LINES || !picks.every(isPick)) throw new PickError("picks");
  if (!picks.some(isMark)) throw new PickError("empty");
  return picks;
}

export class Picks {
  readonly #now: () => number;
  readonly #random: () => number;
  readonly #lines: StoryLines;
  readonly #open = new Map<string, OpenSheet>();
  readonly #sentByWallet = new RecentTimes(DAY_MS);
  readonly #dealtToClient = new RecentTimes(CLIENT_WINDOW_MS);
  readonly #wallets = new Set<string>();
  #signatures = new Set<string>();
  #chain: string;
  #sheets = 0;
  #marks = 0;

  constructor({ cast, chain, now, random }: PicksSetup) {
    this.#lines = new StoryLines(cast);
    this.#chain = chain;
    this.#now = now;
    this.#random = random;
  }

  addLine(entry: StoryEntry, hash: string): void {
    this.#lines.add(entry, hash);
  }

  addLogged(entry: LoggedSheet): void {
    if (entry.type === "picks" && Array.isArray(entry.lines)) this.#count(entry, Date.parse(entry.at));
  }

  taken(sheet: SignedSheet): void {
    this.#count(sheet, this.#now());
    this.#open.delete(sheet.wallet);
  }

  reset(chain: string): void {
    this.#chain = chain;
    this.#lines.clear();
    this.#open.clear();
  }

  deal({ wallet }: DealInput, client: string): DealtSheet {
    if (!isWallet(wallet)) throw new PickError("wallet");
    const mine = this.#sheetOf(wallet);
    if (mine) return this.#shown(mine);
    const now = this.#now();
    this.#checkLimits(wallet, client, now);
    const chosen = this.#lines.choose(SHEET_LINES, wallet, this.#random);
    if (!chosen) throw new PickError("none");
    const lines = chosen.map((line) => line.id);
    const sheet = { id: sheetId(lines), wallet, lines, ns: chosen.map((line) => line.n), dealt: now };
    this.#open.set(wallet, sheet);
    this.#dealtToClient.add(client, now, now);
    return this.#shown(sheet);
  }

  prepare({ wallet, sheet, picks }: PrepareInput): string {
    if (!isWallet(wallet)) throw new PickError("wallet");
    const mine = this.#sheetOf(wallet);
    if (!mine || mine.id !== sheet) throw new PickError("sheet");
    const checked = checkedPicks(picks);
    const picked = mine.ns.flatMap((n, i) => (checked[i] ? { n, pick: checked[i] } : []));
    return buildMessage({ picks: picked, sheet: mine.id, wallet, chain: this.#chain, time: new Date(this.#now()).toISOString() });
  }

  submit({ message, signature }: SubmitInput): SignedSheet {
    const said = parseMessage(message);
    if (!said || typeof message !== "string") throw new PickError("message");
    if (said.chain !== this.#chain) throw new PickError("chain");
    if (!this.#isFresh(Date.parse(said.time))) throw new PickError("stale");
    if (typeof signature !== "string" || !verifySignature(message, signature, said.wallet)) throw new PickError("signature");
    if (this.#signatures.has(signature)) throw new PickError("again");
    const mine = this.#sheetOf(said.wallet);
    if (!mine || mine.id !== said.sheet || !mine.ns.every((n, i) => n === said.picks[i]?.n)) throw new PickError("sheet");
    checkedPicks(said.picks.map(({ pick }) => pick));
    return {
      id: crypto.createHash("sha256").update(signature).digest("base64url").slice(0, SHORT_ID_CHARS),
      wallet: said.wallet,
      chain: said.chain,
      sheet: mine.id,
      dealt: new Date(mine.dealt).toISOString(),
      lines: said.picks.flatMap(({ n, pick }, i) => (mine.lines[i] ? { n, entry: mine.lines[i], pick } : [])),
      message,
      signature,
    };
  }

  info(): PicksInfo {
    return { size: SHEET_LINES, sheets: this.#sheets, picks: this.#marks, wallets: this.#wallets.size };
  }

  toJSON(): { open: OpenSheet[] } {
    return { open: [...this.#open.values()].filter((sheet) => this.#isOpen(sheet)) };
  }

  restore(saved: SavedPicks | null | undefined): void {
    for (const sheet of saved?.open ?? []) {
      if (isWholeSheet(sheet) && this.#holdsAll(sheet) && !this.#wasSent(sheet)) this.#open.set(sheet.wallet, sheet);
    }
  }

  #count({ wallet, chain, signature, lines }: SignedSheet, at: number): void {
    this.#sheets += 1;
    this.#marks += lines.filter(({ pick }) => isMark(pick)).length;
    this.#wallets.add(wallet);
    this.#sentByWallet.add(wallet, at, this.#now());
    this.#remember(signature);
    if (chain === this.#chain) for (const { entry, pick } of lines) this.#lines.mark(entry, wallet, pick);
  }

  #remember(signature: string): void {
    this.#signatures.add(signature);
    if (this.#signatures.size > SIGNATURES_BEFORE_CLEANING) this.#signatures = new Set([...this.#signatures].slice(-SIGNATURES_KEPT));
  }

  #checkLimits(wallet: string, client: string, now: number): void {
    const sent = this.#sentByWallet.of(wallet, now);
    const [oldest] = sent;
    if (oldest !== undefined && sent.length >= SHEETS_PER_WALLET_A_DAY) throw dayRefusal(oldest, now);
    if (this.#dealtToClient.of(client, now).length >= SHEETS_PER_CLIENT) throw new PickError("rate");
    for (const [owner, sheet] of this.#open) if (!this.#isOpen(sheet)) this.#open.delete(owner);
    if (this.#open.size >= SHEETS_OPEN) throw new PickError("full");
  }

  #isFresh(time: number): boolean {
    const now = this.#now();
    return time >= now - MESSAGE_FRESH_MS && time <= now + MESSAGE_AHEAD_MS;
  }

  #isOpen({ dealt }: OpenSheet): boolean {
    return this.#now() - dealt < SHEET_OPEN_MS;
  }

  #holdsAll({ lines }: OpenSheet): boolean {
    return lines.every((id) => this.#lines.holds(id));
  }

  #wasSent({ lines, wallet }: OpenSheet): boolean {
    return lines.some((id) => this.#lines.isPickedBy(id, wallet));
  }

  #sheetOf(wallet: string): OpenSheet | null {
    const sheet = this.#open.get(wallet);
    if (!sheet) return null;
    if (this.#isOpen(sheet) && this.#holdsAll(sheet)) return sheet;
    this.#open.delete(wallet);
    return null;
  }

  #shown({ id, dealt, lines }: OpenSheet): DealtSheet {
    return { sheet: id, expires: new Date(dealt + SHEET_OPEN_MS).toISOString(), lines: this.#lines.shown(lines) };
  }
}
