import crypto from "node:crypto";
import { z } from "zod";
import { shownAnswers } from "./answers.ts";
import type { ShownAnswers } from "./answers.ts";
import { parseDailyReport, Software } from "./daily-report.ts";
import type { Fault } from "./daily-report.ts";
import { dayOf } from "./days.ts";
import type { Day } from "./days.ts";
import type { OldReport } from "./old-report.ts";

const UNNAMED_SOFTWARE = "neuron-node";
const Named = { at: z.iso.date(), id: z.string(), key: z.string(), agrees: z.boolean().nullable() };
const SignedEntry = z.object({ type: z.literal("report"), ...Named, message: z.string(), signature: z.string() });
const ToldEntry = z.object({ type: z.literal("told"), ...Named, genesis: z.string(), since: z.iso.date(), slot: z.number(), from: z.number(), software: z.string(), disagrees: z.number().nullable() });
const ReportEntry = z.discriminatedUnion("type", [SignedEntry, ToldEntry]);
type ToldEntry = z.infer<typeof ToldEntry>;
export type ReportEntry = z.infer<typeof ReportEntry>;

export type Fact = Omit<ToldEntry, "type"> & { solana: number | null; answers: ShownAnswers | null; fault: Fault | null };

export const idOf = (text: string): string => crypto.createHash("sha256").update(text).digest("base64url").slice(0, 12);

function factOf(entry: ReportEntry): Fact | null {
  if (entry.type === "told") return { ...entry, solana: null, answers: null, fault: null };
  const { at, id, key, agrees, message } = entry;
  const report = parseDailyReport(message);
  if (!report) return null;
  const { genesis, since, slot, from, software, solana = null, answers, fault = null, disagrees } = report;
  return { at, id, key, agrees, genesis, since, slot, from, software, solana, answers: answers ? shownAnswers(answers) : null, fault, disagrees: disagrees?.slot ?? null };
}

export type Kept = { entry: ReportEntry; fact: Fact };

export function keptOf(logged: unknown): Kept | null {
  const entry = ReportEntry.safeParse(logged).data;
  const fact = entry ? factOf(entry) : null;
  return entry && fact ? { entry, fact } : null;
}

export const differsAt = ({ disagrees, agrees, slot }: Fact): number | null => disagrees ?? (agrees === false ? slot : null);

export function saysADifference(entry: ReportEntry): boolean {
  const fact = keptOf(entry)?.fact;
  return fact !== undefined && differsAt(fact) !== null;
}

type Told = { at: Day; agrees: boolean | null; dayEnd: number | null };

export function toldOf(r: OldReport, { at, agrees, dayEnd }: Told): ToldEntry | null {
  const disagrees = r.disagrees?.slot ?? (agrees === false ? r.slot : null);
  const hasReachedDayEnd = dayEnd !== null && r.slot >= dayEnd && agrees === true;
  if (disagrees === null && !hasReachedDayEnd) return null;
  const slot = Math.max(r.from, Math.min(dayEnd ?? r.from, r.slot));
  const id = idOf(["told", at, r.key, disagrees].join(" "));
  return { type: "told", at, id, key: r.key, agrees: disagrees === null ? agrees : null, genesis: r.genesis, since: dayOf(r.since * 1000), slot, from: r.from, software: Software.safeParse(r.software).success ? r.software : UNNAMED_SOFTWARE, disagrees };
}
