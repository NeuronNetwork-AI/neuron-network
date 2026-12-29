import { verifySignature } from "../../signatures/index.ts";
import type { DailyReport } from "./daily-report.ts";
import { parseDailyReport } from "./daily-report.ts";
import { dayOf } from "./days.ts";
import type { Day } from "./days.ts";
import type { Block, Blocks, DayEnds } from "./day-ends.ts";
import { idOf, toldOf } from "./facts.ts";
import type { ReportEntry } from "./facts.ts";
import { isFixedShape, parseOldReport } from "./old-report.ts";
import type { OldReport } from "./old-report.ts";
import { OperatorError } from "./refusals.ts";

const MINUTE = 60_000;
const FRESH_MS = 10 * MINUTE;
const AHEAD_MS = 2 * MINUTE;

const NO_DAY_END = "This server hasn't worked out yet where the day before ended. The next report will do.";

export type OurChain = { blocks: Pick<Blocks, "tip" | "block">; dayEnds: Pick<DayEnds, "before" | "at" | "isBeforeAll"> };
export type SignedReport = { message?: unknown; signature?: unknown };
type Signed = { message: string; signature: string };
type Checking = { chain: string; now: number; ours: OurChain };
export type Checked = { id: string; entry: ReportEntry | null; agrees: boolean | null };

const isNow = (day: Day, now: number): boolean => day >= dayOf(now - FRESH_MS) && day <= dayOf(now + AHEAD_MS);
const isNowSecond = (at: number, now: number): boolean => at * 1000 >= now - FRESH_MS && at * 1000 <= now + AHEAD_MS;

function signedBy(key: string, { message, signature }: SignedReport): Signed {
  if (typeof message !== "string" || typeof signature !== "string" || !verifySignature(message, signature, key)) throw new OperatorError("signature");
  return { message, signature };
}

async function agreesWith({ blocks, dayEnds }: OurChain, r: { slot: number } & Block): Promise<boolean | null> {
  if (r.slot > (await blocks.tip())) throw new OperatorError("ahead");
  const our = dayEnds.at(r.slot) ?? (await blocks.block(r.slot));
  return our && our.blockhash === r.blockhash && our.stateRoot === r.stateRoot;
}

function refuseATimeOfDay({ slot, from, day, fault, disagrees }: DailyReport, dayEnds: OurChain["dayEnds"]): void {
  if (disagrees || slot === from) return;
  const isOlderThanWeKnow = fault !== undefined && dayEnds.isBeforeAll(slot);
  if (isOlderThanWeKnow) return;
  const dayEnd = fault ? dayEnds.at(slot) : dayEnds.before(day);
  if (!dayEnd && !fault) throw new OperatorError("down", { message: NO_DAY_END });
  if (dayEnd?.slot !== slot) throw new OperatorError("day");
}

async function checkDaily(r: DailyReport, signed: Signed, ours: OurChain): Promise<Checked> {
  const agrees = await agreesWith(ours, r);
  refuseATimeOfDay(r, ours.dayEnds);
  const id = idOf(signed.signature);
  return { id, agrees, entry: { type: "report", at: r.day, id, key: r.key, agrees, ...signed } };
}

async function checkOld(r: OldReport, { signature }: Signed, { now, ours }: Checking): Promise<Checked> {
  const at = dayOf(now);
  const agrees = await agreesWith(ours, r);
  const entry = toldOf(r, { at, agrees, dayEnd: ours.dayEnds.before(at)?.slot ?? null });
  return { id: entry?.id ?? idOf(signature), agrees, entry };
}

function readOld(message: unknown): OldReport {
  const report = parseOldReport(message);
  if (!report || !isFixedShape(report)) throw new OperatorError("report");
  if (report.disagrees) throw new OperatorError("old");
  return report;
}

function refuseUnless(isThisChain: boolean, isTimely: boolean): void {
  if (!isThisChain) throw new OperatorError("chain");
  if (!isTimely) throw new OperatorError("stale");
}

export async function checkReport(sent: SignedReport, checking: Checking): Promise<Checked> {
  const { chain, now, ours } = checking;
  const daily = parseDailyReport(sent.message);
  if (daily) {
    refuseUnless(daily.genesis === chain, isNow(daily.day, now));
    return checkDaily(daily, signedBy(daily.key, sent), ours);
  }
  const old = readOld(sent.message);
  refuseUnless(old.genesis === chain, isNowSecond(old.at, now));
  return checkOld(old, signedBy(old.key, sent), checking);
}
