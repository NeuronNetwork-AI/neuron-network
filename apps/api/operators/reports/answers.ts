import { BASE58, hasOnly, isCount, isFields } from "./fields.ts";
import type { Fields } from "./fields.ts";

const RECORDED_MAX = 16;
const COUNTED_FIELDS = ["mode", "from", "seen", "run"];
const TAKEN_FIELDS = [...COUNTED_FIELDS, "taken", "recorded"];

export type AnswersCounted = { mode: "all" | "picked" | "none"; from?: number; seen: number; run: number; taken?: number; recorded?: string[] };
export type ShownAnswers = { mode: AnswersCounted["mode"]; from: number | null; seen: number; run: number; taken: number; recorded: string[] };

function recordedOk(list: unknown): boolean {
  if (!Array.isArray(list) || list.length === 0 || list.length > RECORDED_MAX) return false;
  return list.every((m) => typeof m === "string" && BASE58.test(m)) && new Set(list).size === list.length;
}

function takenOk({ taken, recorded }: Fields): boolean {
  return isCount(taken) && (recorded === undefined || recordedOk(recorded));
}

function countsOk({ mode, from: since, seen, run }: Fields, from: number): boolean {
  if (!isCount(seen) || !isCount(run) || run > seen) return false;
  if (mode === "none") return since === undefined && run === 0;
  if (mode !== "all" && mode !== "picked") return false;
  if (mode === "all" && run !== seen) return false;
  return isCount(since) && since >= from;
}

export const countedOk = (a: unknown, from: number): boolean => isFields(a) && hasOnly(a, COUNTED_FIELDS) && countsOk(a, from);
export const countedWithTakenOk = (a: unknown, from: number): boolean => isFields(a) && hasOnly(a, TAKEN_FIELDS) && a["mode"] !== "none" && takenOk(a) && countsOk(a, from);

export function shownAnswers({ mode, from, seen, run, taken, recorded }: AnswersCounted): ShownAnswers {
  return { mode, from: from ?? null, seen, run, taken: taken ?? 0, recorded: recorded ?? [] };
}
