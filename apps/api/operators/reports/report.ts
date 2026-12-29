import { walletBytes } from "../../signatures/index.ts";
import { BASE58, HEX32, hasOnly, isCount, isFields } from "./fields.ts";
import type { Fields } from "./fields.ts";
import { troubleOk } from "./trouble.ts";
import type { Fault } from "./trouble.ts";

export const HEADING = "Neuron Network: an operator's report";
const MESSAGE_MAX = 4096;
const RECORDED_MAX = 16;
const DETAILS_MAX = 8;
const DETAIL_CHARS = 1200;
const VERSIONS: readonly unknown[] = [1, 2, 3, 4, 5];
const REPORT_FIELDS = ["v", "genesis", "key", "slot", "blockhash", "stateRoot", "since", "from", "checked", "solana", "disagrees", "fault", "answers", "software", "at"];
const COUNTED_FIELDS = ["mode", "from", "seen", "run"];
const TAKEN_FIELDS = [...COUNTED_FIELDS, "taken", "recorded"];
const SOFTWARE = /^neuron-node \d+\.\d+\.\d+$/;

type AnswersKept = { checked: boolean; from?: number };
export type AnswersCounted = { mode: "all" | "picked" | "none"; from?: number; seen: number; run: number; taken?: number; recorded?: string[] };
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
  disagrees?: { slot: number };
  fault?: Fault;
};
export type Report = ReportBody & ({ v: 1; answers?: undefined } | { v: 2; answers: AnswersKept } | { v: 3 | 4; answers: AnswersCounted } | { v: 5; answers?: AnswersCounted });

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

const countedOk = (a: unknown, from: number): boolean => isFields(a) && hasOnly(a, COUNTED_FIELDS) && countsOk(a, from);
const countedWithTakenOk = (a: unknown, from: number): boolean => isFields(a) && hasOnly(a, TAKEN_FIELDS) && a["mode"] !== "none" && takenOk(a) && countsOk(a, from);

function keptAnswersOk(r: Fields, from: number): boolean {
  const a = r["answers"];
  if (!isFields(a) || typeof a["checked"] !== "boolean") return false;
  if (!hasOnly(a, ["checked", "from"])) return false;
  return a["checked"] ? isCount(a["from"]) && a["from"] >= from : a["from"] === undefined;
}

function answersOk(r: Fields, from: number): boolean {
  const answers = r["answers"];
  if (r["v"] === 1) return answers === undefined;
  if (r["v"] === 2) return keptAnswersOk(r, from);
  if (r["v"] === 3) return countedOk(answers, from);
  if (r["v"] === 4) return countedWithTakenOk(answers, from);
  return answers === undefined || countedOk(answers, from) || countedWithTakenOk(answers, from);
}

const isDetail = (s: unknown): boolean => typeof s === "string" && s.length <= DETAIL_CHARS;

function toldInWordsOk({ disagrees, fault }: Fields): boolean {
  if (fault !== undefined) return false;
  if (disagrees === undefined) return true;
  if (!isFields(disagrees) || !isCount(disagrees["slot"])) return false;
  const details = disagrees["details"];
  return Array.isArray(details) && details.length <= DETAILS_MAX && details.every(isDetail);
}

function isReport(r: unknown): r is Report {
  if (!isFields(r) || !VERSIONS.includes(r["v"])) return false;
  if (!BASE58.test(r["genesis"] as string) || !walletBytes(r["key"]) || !BASE58.test(r["blockhash"] as string) || !HEX32.test(r["stateRoot"] as string)) return false;
  const { slot, since, from, checked, at, solana, software } = r;
  if (!isCount(slot) || !isCount(since) || !isCount(from) || !isCount(checked) || !isCount(at)) return false;
  if (from > slot || checked !== slot - from) return false;
  if (solana !== undefined && !(isCount(solana) && solana <= slot)) return false;
  if (typeof software !== "string" || software.length > 64) return false;
  return answersOk(r, from) && (r["v"] === 5 ? troubleOk(r) : toldInWordsOk(r));
}

function parsed(text: string): unknown {
  try {
    const read: unknown = JSON.parse(text);
    const saysMoreThanIsRead = JSON.stringify(read) !== text;
    return saysMoreThanIsRead ? null : read;
  } catch {
    return null;
  }
}

export function parseReport(message: unknown): Report | null {
  if (typeof message !== "string" || message.length > MESSAGE_MAX || !message.startsWith(`${HEADING}\n`)) return null;
  const r = parsed(message.slice(HEADING.length + 1));
  return isReport(r) ? r : null;
}

export const saysWhyInWords = (r: Report): boolean => r.v !== 5 && r.disagrees !== undefined;
export const isFixedShape = (r: Report): boolean => hasOnly(r, REPORT_FIELDS) && SOFTWARE.test(r.software);
