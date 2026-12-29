import fs from "node:fs";
import { AppendLog, eachEntry } from "../../append-log/index.ts";
import { dayOf, daysBefore } from "./days.ts";
import type { Day, DayEnds } from "./days.ts";
import { toldOf } from "./facts.ts";
import type { ReportEntry } from "./facts.ts";
import { parseOldReport } from "./old-report.ts";
import type { OldReport } from "./old-report.ts";
import { KEPT_DAYS } from "./report-files.ts";

type Logged = { report: OldReport; at: Day; agrees: boolean | null };
type Moving = { from: string; to: string; chain: string; today: Day; dayEnds: DayEnds };

function reportsIn(file: string, { chain, first }: { chain: string; first: Day }): Logged[] {
  const found: Logged[] = [];
  eachEntry(file, ({ type, at, agrees, message }) => {
    const report = type === "report" ? parseOldReport(message) : null;
    const day = typeof at === "string" ? dayOf(Date.parse(at)) : "";
    if (report?.genesis === chain && day >= first) found.push({ report, at: day, agrees: agrees === true || agrees === false ? agrees : null });
  });
  return found;
}

async function toldByDay(logged: Logged[], dayEnds: DayEnds): Promise<ReportEntry[]> {
  const told = new Map<string, ReportEntry>();
  for (const { report, at, agrees } of logged) {
    const dayEnd = await dayEnds.lastBefore(at);
    const entry = dayEnd === null ? null : toldOf(report, { at, agrees, dayEnd });
    if (entry) told.set(entry.id, entry);
  }
  return [...told.values()].sort((a, b) => a.at.localeCompare(b.at) || a.key.localeCompare(b.key) || a.id.localeCompare(b.id));
}

export async function moveOldLog({ from, to, chain, today, dayEnds }: Moving): Promise<void> {
  if (!fs.existsSync(from) || fs.existsSync(to)) return;
  const entries = await toldByDay(reportsIn(from, { chain, first: daysBefore(today, KEPT_DAYS) }), dayEnds);
  const next = `${to}.next`;
  fs.writeFileSync(next, "");
  const log = new AppendLog(next);
  if (!entries.every((entry) => log.add(entry))) throw new Error(`the older reports couldn't be written to ${next}`);
  fs.renameSync(next, to);
}

export function forgetOldLog(file: string, now: number): void {
  if (!fs.existsSync(file)) return;
  const lastWritten = dayOf(fs.statSync(file).mtimeMs);
  if (lastWritten < daysBefore(dayOf(now), KEPT_DAYS)) fs.rmSync(file);
}
