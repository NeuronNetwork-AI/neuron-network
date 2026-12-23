import crypto from "node:crypto";
import { verifySignature, walletBytes } from "../../signatures/index.ts";

export const HEADING = "Neuron Network: an operator's report";
const MESSAGE_MAX = 4096;
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const HEX32 = /^[0-9a-f]{64}$/;
const RECORDED_MAX = 16;
const DAY = 24 * 3600_000;
const HOUR = 3600_000;

type AnswersKept = { checked: boolean; from?: number };
type AnswersCounted = { mode: "all" | "picked" | "none"; from?: number; seen: number; run: number; taken?: number; recorded?: string[] };
type ReportBody = {
  genesis: string;
  key: string;
  slot: number;
  blockhash: string;
  stateRoot: string;
  since: number;
  from: number;
  checked: number;
  at: number;
  solana?: number;
  software: string;
  disagrees?: { slot: number; details: string[] };
};
export type Report = ReportBody & ({ v: 1; answers?: undefined } | { v: 2; answers: AnswersKept } | { v: 3 | 4; answers: AnswersCounted });

export type LoggedReport = { type: "report"; id: string; at: string; key: string; slot: number; agrees: boolean | null; message: string; signature: string };
export type SignedReport = { message?: unknown; signature?: unknown };
export type Block = { blockhash: string; stateRoot: string };
export type Verdict = { slot: number; kind: "shared" | "alone" } | { slot: number; kind: "odd"; agree: number };
export type ShownAnswers = { checked: boolean; from: number | null } | { mode: AnswersCounted["mode"]; from: number | null; seen: number; run: number; taken: number; recorded: string[] };
export type OperatorsInfo = { operators: number; active: number; reports: number };

type LastReport = Pick<ReportBody, "slot" | "from" | "since" | "checked" | "software"> & {
  last: string;
  solana: number | null;
  answers: ShownAnswers | null;
  agrees: boolean | null;
  disagrees: number | null;
  chain: string;
};
type Tally = { key: string; first: string; reports: number; disagreed: number; matched: number; matchedFirst: number | null; listed: boolean; differs: number[]; ranFrom: number | null; ranTo: number | null };
type Operator = Tally & LastReport;

export type ShownOperator = Pick<Operator, "key" | "first" | "last" | "reports" | "slot" | "from" | "checked" | "agrees" | "disagrees" | "disagreed" | "solana" | "answers" | "software"> & {
  active: boolean;
  verdict: Verdict | null;
  odd: { at: number[]; after: number };
};
export type OperatorsList = { count: number; active: number; reports: number; at: string; list: ShownOperator[] };
export type PendingChecker = { key: string; job: "checks"; since: string; matched: number; needs: number };

export class OperatorError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryIn?: number;

  constructor(code: string, message: string, extra: { status?: number; retryIn?: number } = {}) {
    super(message);
    this.code = code;
    this.status = extra.status || 400;
    if (extra.retryIn) this.retryIn = extra.retryIn;
  }
}

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const isCount = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;

function recordedOk(list: unknown): boolean {
  if (!Array.isArray(list) || list.length === 0 || list.length > RECORDED_MAX) return false;
  return list.every((m) => typeof m === "string" && BASE58.test(m)) && new Set(list).size === list.length;
}

function countedAnswersOk(r: Fields, from: number): boolean {
  const a = r["answers"];
  if (!isFields(a)) return false;
  const fields = r["v"] === 4 ? ["mode", "from", "seen", "run", "taken", "recorded"] : ["mode", "from", "seen", "run"];
  if (Object.keys(a).some((k) => !fields.includes(k))) return false;
  const { mode, seen, run } = a;
  if (!isCount(seen) || !isCount(run) || run > seen) return false;
  if (r["v"] === 4 && (!isCount(a["taken"]) || (a["recorded"] !== undefined && !recordedOk(a["recorded"])))) return false;
  if (mode === "none") return r["v"] === 3 && a["from"] === undefined && run === 0;
  if (mode !== "all" && mode !== "picked") return false;
  if (mode === "all" && run !== seen) return false;
  return isCount(a["from"]) && a["from"] >= from;
}

function keptAnswersOk(r: Fields, from: number): boolean {
  const a = r["answers"];
  if (!isFields(a) || typeof a["checked"] !== "boolean") return false;
  if (Object.keys(a).some((k) => k !== "checked" && k !== "from")) return false;
  return a["checked"] ? isCount(a["from"]) && a["from"] >= from : a["from"] === undefined;
}

function answersOk(r: Fields, from: number): boolean {
  if (r["v"] === 1) return r["answers"] === undefined;
  return r["v"] === 2 ? keptAnswersOk(r, from) : countedAnswersOk(r, from);
}

function disagreesOk(d: unknown): boolean {
  if (d === undefined) return true;
  if (!d || typeof d !== "object" || !("slot" in d) || !isCount(d.slot) || !("details" in d) || !Array.isArray(d.details) || d.details.length > 8) return false;
  return d.details.every((s) => typeof s === "string" && s.length <= 1200);
}

function isReport(r: unknown): r is Report {
  if (!isFields(r) || ![1, 2, 3, 4].includes(r["v"] as number)) return false;
  if (!BASE58.test(r["genesis"] as string) || !walletBytes(r["key"]) || !BASE58.test(r["blockhash"] as string) || !HEX32.test(r["stateRoot"] as string)) return false;
  const { slot, since, from, checked, at, solana, software } = r;
  if (!isCount(slot) || !isCount(since) || !isCount(from) || !isCount(checked) || !isCount(at)) return false;
  if (from > slot || checked !== slot - from) return false;
  if (solana !== undefined && !(isCount(solana) && solana <= slot)) return false;
  if (typeof software !== "string" || software.length > 64) return false;
  return answersOk(r, from) && disagreesOk(r["disagrees"]);
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function parseReport(message: unknown): Report | null {
  if (typeof message !== "string" || message.length > MESSAGE_MAX || !message.startsWith(`${HEADING}\n`)) return null;
  const r = parsed(message.slice(HEADING.length + 1));
  return isReport(r) ? r : null;
}

const DEFAULT_LIMITS = {
  gapMs: 4 * 60_000,
  freshMs: 10 * 60_000,
  aheadMs: 2 * 60_000,
  aheadSlots: 5,
  newKeysPerDay: 5,
  maxKeys: 5000,
  activeMs: 30 * 60_000,
  listMax: 500,
  listAfter: 3,
  listSpanMs: 15 * 60_000,
  perHour: 1200,
  oddAfter: 3,
  differsKept: 64,
};
export type Limits = typeof DEFAULT_LIMITS;

export type OurChain = { chain: string; tip: () => Promise<number>; block: (slot: number) => Promise<Block | null> };

function shownAnswers(r: Report): ShownAnswers | null {
  if (r.v === 1) return null;
  if (r.v === 2) return { checked: r.answers.checked, from: r.answers.checked ? (r.answers.from ?? null) : null };
  const { mode, from, seen, run, taken, recorded } = r.answers;
  return { mode, from: from === undefined ? null : from, seen, run, taken: taken || 0, recorded: recorded || [] };
}

export class Operators {
  chain: string;
  readonly tip: OurChain["tip"];
  readonly block: OurChain["block"];
  readonly limits: Limits;
  readonly now: () => number;
  readonly byKey = new Map<string, Operator>();
  readonly newKeys = new Map<string, number[]>();
  readonly busy = new Set<string>();
  readonly recent: number[] = [];
  seen = new Set<unknown>();

  constructor({ chain, tip, block, limits = {}, now = Date.now }: OurChain & { limits?: Partial<Limits>; now?: () => number }) {
    this.chain = chain;
    this.tip = tip;
    this.block = block;
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    this.now = now;
  }

  lastHour(now: number): number {
    while (this.recent[0] !== undefined && now - this.recent[0] >= HOUR) this.recent.shift();
    return this.recent.length;
  }

  addLogged(entry: Record<string, unknown> | null): void {
    if (!entry || entry["type"] !== "report") return;
    const r = parseReport(entry["message"]);
    if (!r) return;
    this.seen.add(entry["signature"]);
    this.count(r, entry as Pick<LoggedReport, "at" | "agrees">);
  }

  count(r: Report, entry: Pick<LoggedReport, "at" | "agrees">): void {
    const at = Date.parse(entry.at);
    const newest = this.recent.at(-1);
    if (newest === undefined || at >= newest) this.recent.push(at);
    const old = this.byKey.get(r.key);
    const f: Tally = old && old.chain === r.genesis ? old : { key: r.key, first: entry.at, reports: 0, disagreed: 0, matched: 0, matchedFirst: null, listed: false, differs: [], ranFrom: null, ranTo: null };
    f.reports += 1;
    if (entry.agrees === true && !r.disagrees) {
      f.matched += 1;
      if (f.matchedFirst === null) f.matchedFirst = at;
      if (f.matched >= this.limits.listAfter && at - f.matchedFirst >= this.limits.listSpanMs) f.listed = true;
      f.ranFrom = f.ranFrom === null ? r.from : Math.min(f.ranFrom, r.from);
      f.ranTo = f.ranTo === null ? r.slot : Math.max(f.ranTo, r.slot);
    }
    const differs = r.disagrees ? r.disagrees.slot : entry.agrees === false ? r.slot : null;
    if (differs !== null && !f.differs.includes(differs)) {
      f.differs.push(differs);
      if (f.differs.length > this.limits.differsKept) f.differs.shift();
    }
    if (r.disagrees || entry.agrees === false) f.disagreed += 1;
    const last: LastReport = {
      last: entry.at,
      slot: r.slot,
      from: r.from,
      since: r.since,
      checked: r.checked,
      solana: r.solana === undefined ? null : r.solana,
      software: r.software,
      answers: shownAnswers(r),
      agrees: entry.agrees,
      disagrees: r.disagrees ? r.disagrees.slot : null,
      chain: r.genesis,
    };
    this.byKey.set(r.key, Object.assign(f, last));
  }

  reset(chain: string): void {
    this.chain = chain;
  }

  async take({ message, signature }: SignedReport, client = "?"): Promise<LoggedReport> {
    const r = parseReport(message);
    if (!r) throw new OperatorError("report", "That isn't an operator's report.");
    if (r.genesis !== this.chain) throw new OperatorError("chain", "That report is for another chain than this one.");
    const now = this.now();
    if (!(r.at * 1000 >= now - this.limits.freshMs && r.at * 1000 <= now + this.limits.aheadMs)) throw new OperatorError("stale", "That report's time is too far from this clock's. Check the operator's clock.");
    if (typeof message !== "string" || typeof signature !== "string" || !verifySignature(message, signature, r.key)) throw new OperatorError("signature", "The signature isn't the report's key's.");
    if (this.seen.has(signature)) throw new OperatorError("again", "That report was already sent.");

    const known = this.byKey.get(r.key);
    const news = Boolean(known && r.disagrees && known.disagrees === null);
    if (!(news && known?.listed) && this.lastHour(now) >= this.limits.perHour) {
      throw new OperatorError("hour", "This server has taken all the reports it takes in an hour. The next one will do.", { status: 429, retryIn: Math.ceil(((this.recent[0] ?? now) + HOUR - now) / 1000) });
    }
    if (known) {
      const wait = Date.parse(known.last) + this.limits.gapMs - now;
      if (wait > 0 && !news) throw new OperatorError("soon", "That key reported a moment ago.", { status: 429, retryIn: Math.ceil(wait / 1000) });
    } else {
      this.countNewKey(client, now);
    }

    if (this.busy.has(r.key)) throw new OperatorError("soon", "That key is reporting right now.", { status: 429, retryIn: 5 });
    this.busy.add(r.key);
    let agrees: boolean | null;
    try {
      const tip = await this.tip();
      if (r.slot > tip + this.limits.aheadSlots) throw new OperatorError("ahead", "That report's block is past this chain's newest block.");
      const ours = r.slot <= tip ? await this.block(r.slot) : null;
      agrees = ours ? ours.blockhash === r.blockhash && ours.stateRoot === r.stateRoot : null;
    } finally {
      this.busy.delete(r.key);
    }
    return {
      type: "report",
      id: crypto.createHash("sha256").update(signature).digest("base64url").slice(0, 12),
      at: new Date(now).toISOString(),
      key: r.key,
      slot: r.slot,
      agrees,
      message,
      signature,
    };
  }

  countNewKey(client: string, now: number): void {
    if (this.byKey.size >= this.limits.maxKeys) throw new OperatorError("full", "No new operators can be listed right now.", { status: 429 });
    const mine = (this.newKeys.get(client) || []).filter((t) => now - t < DAY);
    if (mine.length >= this.limits.newKeysPerDay) throw new OperatorError("rate", "That's a lot of new operators from one place today.", { status: 429 });
    this.newKeys.set(client, [...mine, now]);
    if (this.newKeys.size > 20000) for (const [c, ts] of this.newKeys) if (!ts.some((t) => now - t < DAY)) this.newKeys.delete(c);
  }

  taken(entry: LoggedReport): void {
    this.seen.add(entry.signature);
    if (this.seen.size > 40000) this.seen = new Set([...this.seen].slice(-20000));
    const r = parseReport(entry.message);
    if (r) this.count(r, entry);
  }

  verdict(f: Operator, slot: number): Verdict {
    let agree = 0;
    for (const g of this.byKey.values()) {
      if (g === f || g.chain !== this.chain || !g.listed) continue;
      if (g.differs.includes(slot)) return { slot, kind: "shared" };
      if (g.ranFrom !== null && g.ranTo !== null && g.ranFrom < slot && slot <= g.ranTo) agree += 1;
    }
    return agree ? { slot, kind: "odd", agree } : { slot, kind: "alone" };
  }

  oddBlocks(f: Operator): number[] {
    return f.differs.filter((slot) => this.verdict(f, slot).kind === "odd");
  }

  isListed(f: Operator): boolean {
    return f.chain === this.chain && f.listed && this.oddBlocks(f).length < this.limits.oddAfter;
  }

  isActive(f: Operator, now = this.now()): boolean {
    return this.isListed(f) && now - Date.parse(f.last) < this.limits.activeMs;
  }

  info(): OperatorsInfo {
    const now = this.now();
    let operators = 0;
    let active = 0;
    let reports = 0;
    for (const f of this.byKey.values()) {
      if (!this.isListed(f)) continue;
      operators += 1;
      reports += f.reports;
      if (this.isActive(f, now)) active += 1;
    }
    return { operators, active, reports };
  }

  pending(): PendingChecker[] {
    const now = this.now();
    return [...this.byKey.values()]
      .filter((f) => f.chain === this.chain && !f.listed && f.disagreed === 0 && now - Date.parse(f.last) < this.limits.activeMs)
      .map((f): PendingChecker => ({ key: f.key, job: "checks", since: f.first, matched: f.matched, needs: this.limits.listAfter }))
      .sort((a, b) => Date.parse(a.since) - Date.parse(b.since))
      .slice(0, this.limits.listMax);
  }

  list(): OperatorsList {
    const now = this.now();
    const rows = [...this.byKey.values()]
      .filter((f) => this.isListed(f))
      .map((f): ShownOperator => {
        const differs = f.disagrees !== null ? f.disagrees : f.agrees === false ? f.slot : null;
        const verdict = differs === null ? null : this.verdict(f, differs);
        const odd = { at: this.oddBlocks(f), after: this.limits.oddAfter };
        return { key: f.key, first: f.first, last: f.last, active: this.isActive(f, now), reports: f.reports, slot: f.slot, from: f.from, checked: f.checked, agrees: f.agrees, disagrees: f.disagrees, disagreed: f.disagreed, verdict, odd, solana: f.solana, answers: f.answers, software: f.software };
      })
      .sort((a, b) => Number(b.active) - Number(a.active) || Date.parse(a.first) - Date.parse(b.first));
    const { operators, active, reports } = this.info();
    return { count: operators, active, reports, at: new Date(now).toISOString(), list: rows.slice(0, this.limits.listMax) };
  }
}
