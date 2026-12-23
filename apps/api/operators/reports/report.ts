import { walletBytes } from "../../signatures/index.ts";

export const HEADING = "Neuron Network: an operator's report";
const MESSAGE_MAX = 4096;
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const HEX32 = /^[0-9a-f]{64}$/;
const RECORDED_MAX = 16;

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
  disagrees?: { slot: number; details: string[] };
};
export type Report = ReportBody & ({ v: 1; answers?: undefined } | { v: 2; answers: AnswersKept } | { v: 3 | 4; answers: AnswersCounted });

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
