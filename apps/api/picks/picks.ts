import crypto from "node:crypto";
import { verifySignature, walletBytes } from "../signatures/index.ts";

export const SHEET = 10;
export const PICKS = ["good", "not good", "not sure"] as const;
const HEADER = "Neuron Network: my picks on the live story";
const FOOTER = "Signing this costs nothing and moves no funds. Your picks and wallet address are public.";

export type ReaderPick = (typeof PICKS)[number];
export type PickErrorCode = "wallet" | "day" | "rate" | "full" | "none" | "sheet" | "picks" | "empty" | "message" | "chain" | "stale" | "signature" | "again" | "down";
export type PicksMessage = { picks: { n: number; pick: ReaderPick }[]; sheet: string; wallet: string; chain: string; time: string };

export type DealInput = { wallet?: unknown };
export type PrepareInput = { wallet?: unknown; sheet?: unknown; picks?: unknown };
export type SubmitInput = { message?: unknown; signature?: unknown };

export type LineBefore = { who: string; name: string; kind: string; line: string };
export type DealtLine = { n: number; chapter: number; who: string; name: string; kind: string; question: string; line: string; exact?: string | undefined; before: LineBefore[] };
export type DealtSheet = { sheet: string; expires: string; lines: DealtLine[] };
export type PicksInfo = { size: number; sheets: number; picks: number; wallets: number };

export type CastMember = { id: string; name: string };
export type StoryLine = { type: "line"; n: number; chapter: number; who: string; name?: string | undefined; kind: string; question: string; line: string; raw: string };
export type StoryEntry = StoryLine | { type: "start" | "chapter" | "pass" };
export type SignedLine = { n: number; entry: string; pick: ReaderPick };
export type SignedSheet = { id: string; wallet: string; chain: string; sheet: string; dealt: string; lines: SignedLine[]; message: string; signature: string };
export type LoggedSheet = SignedSheet & { type: "picks"; at: string };
export type OpenSheet = { id: string; wallet: string; lines: string[]; ns: number[]; dealt: number };
export type SavedPicks = { open?: (OpenSheet | null)[] };

type Line = Omit<StoryLine, "type"> & { id: string; seq: number; by: Map<string, ReaderPick> };
type Limits = typeof DEFAULT_LIMITS;
type PicksSetup = { cast: CastMember[]; chain: string; limits?: Partial<Limits>; now?: () => number; random?: () => number };

export class PickError extends Error {
  readonly code: PickErrorCode;
  readonly status: number;
  readonly retryIn: number | undefined;

  constructor(code: PickErrorCode, message: string, { status = 400, retryIn }: { status?: number; retryIn?: number } = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryIn = retryIn;
  }
}

const sha256 = (s: string): string => crypto.createHash("sha256").update(s).digest("hex");
export const sheetId = (entryHashes: string[]): string => sha256(entryHashes.join("\n"));
const isWallet = (address: unknown): address is string => walletBytes(address) !== null;

export function buildMessage({ picks, sheet, wallet, chain, time }: PicksMessage): string {
  const lines = picks.map((p) => `Line ${p.n}: ${p.pick}`).join("\n");
  return `${HEADER}\n\n${lines}\nSheet: ${sheet}\n\nWallet: ${wallet}\nChain: ${chain}\nTime: ${time}\n\n${FOOTER}`;
}

const MESSAGE = new RegExp(
  `^${HEADER}\\n\\n((?:Line \\d{1,12}: (?:${PICKS.join("|")})\\n){${SHEET}})Sheet: ([0-9a-f]{64})\\n\\nWallet: ([1-9A-HJ-NP-Za-km-z]{32,44})\\nChain: ([1-9A-HJ-NP-Za-km-z]{32,44})\\nTime: (\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z)\\n\\n${FOOTER.replace(/\./g, "\\.")}$`
);

export function parseMessage(message: unknown): PicksMessage | null {
  const m = typeof message === "string" ? MESSAGE.exec(message) : null;
  if (!m) return null;
  const [, marked = "", sheet = "", wallet = "", chain = "", time = ""] = m;
  const picks = [...marked.matchAll(/^Line (\d+): (.+)$/gm)].map(([, n, pick]) => ({ n: Number(n), pick: pick as ReaderPick }));
  const out = { picks, sheet, wallet, chain, time };
  return buildMessage(out) === message ? out : null;
}

const DEFAULT_LIMITS = {
  perLine: 3,
  window: 3000,
  context: 4,
  sheetMs: 30 * 60_000,
  margin: 300,
  walletPerDay: 20,
  clientPer10Min: 12,
  openMax: 500,
  freshMs: 5 * 60_000,
  aheadMs: 60_000,
};

const DAY = 24 * 3600_000;
const bare = (s: string): string => String(s || "").replace(/["“”]/g, "").trim().replace(/[.,;:!?]+$/, "");

export class Picks {
  cast: CastMember[];
  chain: string;
  limits: Limits;
  now: () => number;
  random: () => number;
  lines: Line[];
  first: number;
  byId: Map<string, Line>;
  open: Map<string, OpenSheet>;
  sent: Map<string, number[]>;
  byClient: Map<string, number[]>;
  seen: Set<string>;
  wallets: Set<string>;
  totals: { sheets: number; picks: number };

  constructor({ cast, chain, limits = {}, now = Date.now, random = Math.random }: PicksSetup) {
    this.cast = cast;
    this.chain = chain;
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    this.now = now;
    this.random = random;
    this.lines = [];
    this.first = 0;
    this.byId = new Map();
    this.open = new Map();
    this.sent = new Map();
    this.byClient = new Map();
    this.seen = new Set();
    this.wallets = new Set();
    this.totals = { sheets: 0, picks: 0 };
  }

  nameOf(id: string): string {
    const c = this.cast.find((x) => x.id === id);
    return c ? c.name : id;
  }

  addLine(entry: StoryEntry | null, id: string | null): void {
    if (!entry || entry.type !== "line" || !id || this.byId.has(id)) return;
    const line: Line = { id, seq: this.first + this.lines.length, n: entry.n, chapter: entry.chapter, who: entry.who, name: entry.name, kind: entry.kind, question: entry.question, line: entry.line, raw: entry.raw, by: new Map() };
    this.lines.push(line);
    this.byId.set(id, line);
    while (this.lines.length > this.limits.window) {
      const gone = this.lines.shift();
      if (gone) this.byId.delete(gone.id);
      this.first += 1;
    }
  }

  addLogged(entry: LoggedSheet | null): void {
    if (!entry || entry.type !== "picks" || !Array.isArray(entry.lines)) return;
    this.totals.sheets += 1;
    this.wallets.add(entry.wallet);
    this.seen.add(entry.signature);
    const at = Date.parse(entry.at);
    if (this.now() - at < DAY) this.sent.set(entry.wallet, [...(this.sent.get(entry.wallet) || []), at]);
    for (const l of entry.lines) {
      if (l.pick !== "not sure") this.totals.picks += 1;
      const line = entry.chain === this.chain ? this.byId.get(l.entry) : null;
      if (line) line.by.set(entry.wallet, l.pick);
    }
  }

  reset(chain: string): void {
    this.chain = chain;
    this.first += this.lines.length;
    this.lines = [];
    this.byId.clear();
    this.open.clear();
  }

  marked(line: Line): number {
    let k = 0;
    for (const p of line.by.values()) if (p !== "not sure") k += 1;
    return k;
  }

  sheetOf(wallet: string): OpenSheet | null {
    const s = this.open.get(wallet);
    if (!s) return null;
    if (this.now() - s.dealt < this.limits.sheetMs && s.lines.every((id) => this.byId.has(id))) return s;
    this.open.delete(wallet);
    return null;
  }

  view(sheet: OpenSheet): DealtSheet {
    return {
      sheet: sheet.id,
      expires: new Date(sheet.dealt + this.limits.sheetMs).toISOString(),
      lines: sheet.lines.flatMap((id) => {
        const l = this.byId.get(id);
        if (!l) return [];
        const before: LineBefore[] = [];
        for (let i = l.seq - this.first - 1; i >= 0 && before.length < this.limits.context; i--) {
          const b = this.lines[i];
          if (!b || b.chapter !== l.chapter) break;
          before.unshift({ who: b.who, name: b.name || this.nameOf(b.who), kind: b.kind, line: b.line });
        }
        return { n: l.n, chapter: l.chapter, who: l.who, name: l.name || this.nameOf(l.who), kind: l.kind, question: l.question, line: l.line, exact: bare(l.raw) !== bare(l.line) ? l.raw : undefined, before };
      }),
    };
  }

  deal({ wallet }: DealInput, client = "?"): DealtSheet {
    if (!isWallet(wallet)) throw new PickError("wallet", "That isn't a Solana wallet address.");
    const mine = this.sheetOf(wallet);
    if (mine) return this.view(mine);
    const now = this.now();
    const sent = (this.sent.get(wallet) || []).filter((t) => now - t < DAY);
    this.sent.set(wallet, sent);
    const [oldest] = sent;
    if (oldest !== undefined && sent.length >= this.limits.walletPerDay) {
      const retryIn = Math.ceil((DAY - (now - oldest)) / 1000);
      const hours = Math.ceil(retryIn / 3600);
      throw new PickError("day", `You've read a lot of lines today. You can read more in ${hours === 1 ? "an hour" : `${hours} hours`}.`, { status: 429, retryIn });
    }
    const dealt = (this.byClient.get(client) || []).filter((t) => now - t < 600_000);
    this.byClient.set(client, dealt);
    if (dealt.length >= this.limits.clientPer10Min) throw new PickError("rate", "That's a lot of new lines from one place. Try again in a few minutes.", { status: 429 });
    for (const [w, s] of this.open) if (now - s.dealt >= this.limits.sheetMs) this.open.delete(w);
    if (this.open.size >= this.limits.openMax) throw new PickError("full", "A lot of people are reading lines right now. Try again in a few minutes.", { status: 429 });
    const from = this.first + this.lines.length + this.limits.margin - this.limits.window;
    const can = this.lines.filter((l) => l.seq >= from && !l.by.has(wallet) && this.marked(l) < this.limits.perLine);
    const begun = can.filter((l) => l.by.size > 0).slice(0, SHEET);
    const fresh = can.filter((l) => l.by.size === 0);
    while (begun.length < SHEET && fresh.length) begun.push(...fresh.splice(Math.floor(this.random() * fresh.length), 1));
    if (begun.length < SHEET) throw new PickError("none", "There aren't ten new lines for you yet. Try again in a little while.", { status: 409 });
    const dealing = begun.sort((a, b) => a.seq - b.seq);
    const lines = dealing.map((l) => l.id);
    const sheet = { id: sheetId(lines), wallet, lines, ns: dealing.map((l) => l.n), dealt: now };
    this.open.set(wallet, sheet);
    dealt.push(now);
    if (this.byClient.size > 20000) for (const [c, ts] of this.byClient) if (!ts.some((t) => now - t < 600_000)) this.byClient.delete(c);
    return this.view(sheet);
  }

  checkPicks(picks: unknown): ReaderPick[] {
    if (!Array.isArray(picks) || picks.length !== SHEET || !picks.every((p): p is ReaderPick => PICKS.includes(p))) throw new PickError("picks", "That isn't a set of picks this page made. Send it again.");
    if (picks.every((p) => p === "not sure")) throw new PickError("empty", "Mark at least one line good or not good before you send.");
    return picks;
  }

  prepare({ wallet, sheet, picks }: PrepareInput): string {
    if (!isWallet(wallet)) throw new PickError("wallet", "That isn't a Solana wallet address.");
    const mine = this.sheetOf(wallet);
    if (!mine || mine.id !== sheet) throw new PickError("sheet", "Those lines have timed out. Start again with ten new ones.", { status: 409 });
    const marks = this.checkPicks(picks);
    return buildMessage({ picks: mine.ns.flatMap((n, i) => (marks[i] ? { n, pick: marks[i] } : [])), sheet: mine.id, wallet, chain: this.chain, time: new Date(this.now()).toISOString() });
  }

  submit({ message, signature }: SubmitInput): SignedSheet {
    const m = parseMessage(message);
    if (!m || typeof message !== "string") throw new PickError("message", "That isn't a set of picks this page made. Send it again.");
    if (m.chain !== this.chain) throw new PickError("chain", "Those picks were signed for another chain. Start again.");
    const now = this.now();
    const at = Date.parse(m.time);
    if (!(at >= now - this.limits.freshMs && at <= now + this.limits.aheadMs)) throw new PickError("stale", "That took too long to sign. Send it again.");
    if (typeof signature !== "string" || !verifySignature(message, signature, m.wallet)) throw new PickError("signature", "The signature doesn't match the wallet.");
    if (this.seen.has(signature)) throw new PickError("again", "Those picks were already sent.");
    const mine = this.sheetOf(m.wallet);
    if (!mine || mine.id !== m.sheet || !mine.ns.every((n, i) => n === m.picks[i]?.n)) throw new PickError("sheet", "Those lines have timed out. Start again with ten new ones.", { status: 409 });
    this.checkPicks(m.picks.map((p) => p.pick));

    return {
      id: crypto.createHash("sha256").update(signature).digest("base64url").slice(0, 12),
      wallet: m.wallet,
      chain: m.chain,
      sheet: mine.id,
      dealt: new Date(mine.dealt).toISOString(),
      lines: m.picks.flatMap(({ n, pick }, i) => (mine.lines[i] ? { n, entry: mine.lines[i], pick } : [])),
      message,
      signature,
    };
  }

  taken(sheet: SignedSheet): void {
    const now = this.now();
    for (const l of sheet.lines) {
      const line = this.byId.get(l.entry);
      if (line) line.by.set(sheet.wallet, l.pick);
      if (l.pick !== "not sure") this.totals.picks += 1;
    }
    this.totals.sheets += 1;
    this.wallets.add(sheet.wallet);
    this.open.delete(sheet.wallet);
    this.seen.add(sheet.signature);
    if (this.seen.size > 20000) this.seen = new Set([...this.seen].slice(-10000));
    this.sent.set(sheet.wallet, [...(this.sent.get(sheet.wallet) || []).filter((t) => now - t < DAY), now]);
    if (this.sent.size > 20000) for (const [w, ts] of this.sent) if (!ts.some((t) => now - t < DAY)) this.sent.delete(w);
  }

  info(): PicksInfo {
    return { size: SHEET, sheets: this.totals.sheets, picks: this.totals.picks, wallets: this.wallets.size };
  }

  toJSON(): { open: OpenSheet[] } {
    const now = this.now();
    return { open: [...this.open.values()].filter((s) => now - s.dealt < this.limits.sheetMs) };
  }

  restore(saved: SavedPicks | null | undefined): void {
    for (const s of (saved && saved.open) || []) {
      if (s && Array.isArray(s.lines) && s.lines.length === SHEET && s.lines.every((id) => this.byId.has(id)) && sheetId(s.lines) === s.id) this.open.set(s.wallet, s);
    }
  }
}
