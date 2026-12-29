import fs from "node:fs";
import { AppendLog, eachEntry } from "../../append-log/index.ts";
import { dayOf, daysBefore } from "./days.ts";
import type { Day } from "./days.ts";
import { saysADifference, toldOf } from "./facts.ts";
import type { ReportEntry } from "./facts.ts";
import { slotsAtMidnight } from "./midnights.ts";
import { parseOldReport } from "./old-report.ts";
import type { OldReport } from "./old-report.ts";
import { KEPT_DAYS } from "./report-files.ts";
import type { ReportPaths } from "./report-files.ts";

type Logged = { report: OldReport; at: number; agrees: boolean | null };
type Forgetting = { file: string; now: () => number; log: (line: string) => void };
type Moving = { from: string; to: ReportPaths; chain: string; today: Day };

function reportsIn(file: string, chain: string): Logged[] {
  const found: Logged[] = [];
  eachEntry(file, ({ type, at, agrees, message }) => {
    const report = type === "report" ? parseOldReport(message) : null;
    const arrived = typeof at === "string" ? Date.parse(at) : Number.NaN;
    if (report?.genesis === chain && !Number.isNaN(arrived)) found.push({ report, at: arrived, agrees: agrees === true || agrees === false ? agrees : null });
  });
  return found;
}

function toldByDay(logged: readonly Logged[], today: Day): ReportEntry[] {
  const first = daysBefore(today, KEPT_DAYS);
  const slotAtMidnight = slotsAtMidnight(logged.filter(({ agrees }) => agrees === true).map(({ report, at }) => ({ at, slot: report.slot })));
  const told = new Map<string, ReportEntry>();
  for (const { report, at: arrived, agrees } of logged) {
    const at = dayOf(arrived);
    const entry = at >= first ? toldOf(report, { at, agrees, dayEnd: slotAtMidnight(at) }) : null;
    if (entry) told.set(entry.id, entry);
  }
  return [...told.values()].sort((a, b) => a.at.localeCompare(b.at) || a.key.localeCompare(b.key) || a.id.localeCompare(b.id));
}

export function moveOldLog({ from, to, chain, today }: Moving): void {
  if (!fs.existsSync(from) || fs.existsSync(to.published)) return;
  const isPublicNow = (entry: ReportEntry): boolean => entry.at < today || saysADifference(entry);
  const entries = toldByDay(reportsIn(from, chain), today);
  writeWhole(to.waiting, entries.filter((entry) => !isPublicNow(entry)));
  writeWhole(to.published, entries.filter(isPublicNow));
}

function writeWhole(to: string, entries: readonly ReportEntry[]): void {
  const next = `${to}.next`;
  fs.writeFileSync(next, "");
  const log = new AppendLog(next);
  if (!entries.every((entry) => log.add(entry))) throw new Error(`the older reports couldn't be written to ${next}`);
  fs.renameSync(next, to);
}

function forgetOldLog(file: string, now: number): void {
  if (!fs.existsSync(file)) return;
  const lastWritten = dayOf(fs.statSync(file).mtimeMs);
  if (lastWritten < daysBefore(dayOf(now), KEPT_DAYS)) fs.rmSync(file);
}

export function oldLogForgetter({ file, now, log }: Forgetting): () => void {
  let lookedOn: Day | null = null;
  return () => {
    const today = dayOf(now());
    if (lookedOn === today) return;
    lookedOn = today;
    try {
      forgetOldLog(file, now());
    } catch (e) {
      log(`operators' reports: the older log couldn't be removed (${(e as Error).message}); trying again tomorrow`);
    }
  };
}
