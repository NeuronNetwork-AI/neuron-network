import { walletBytes } from "../../signatures/index.ts";
import { countedOk, countedWithTakenOk } from "./answers.ts";
import { Software } from "./daily-report.ts";
import { BASE58, HEX32, hasOnly, isCount, isFields } from "./fields.ts";
import type { Fields } from "./fields.ts";
import { bodyOf } from "./message.ts";

const DETAILS_MAX = 8;
const DETAIL_CHARS = 1200;
const VERSIONS: readonly unknown[] = [1, 2, 3, 4];
const REPORT_FIELDS = ["v", "genesis", "key", "slot", "blockhash", "stateRoot", "since", "from", "checked", "solana", "disagrees", "answers", "software", "at"];

export type OldReport = {
  v: number;
  genesis: string;
  key: string;
  slot: number;
  blockhash: string;
  stateRoot: string;
  since: number;
  from: number;
  checked: number;
  at: number;
  software: string;
  disagrees?: { slot: number };
};

function keptAnswersOk(a: unknown, from: number): boolean {
  if (!isFields(a) || typeof a["checked"] !== "boolean") return false;
  if (!hasOnly(a, ["checked", "from"])) return false;
  return a["checked"] ? isCount(a["from"]) && a["from"] >= from : a["from"] === undefined;
}

function answersOk(r: Fields, from: number): boolean {
  const answers = r["answers"];
  if (r["v"] === 1) return answers === undefined;
  if (r["v"] === 2) return keptAnswersOk(answers, from);
  return r["v"] === 3 ? countedOk(answers, from) : countedWithTakenOk(answers, from);
}

const isDetail = (s: unknown): boolean => typeof s === "string" && s.length <= DETAIL_CHARS;

function toldInWordsOk({ disagrees }: Fields): boolean {
  if (disagrees === undefined) return true;
  if (!isFields(disagrees) || !isCount(disagrees["slot"])) return false;
  const details = disagrees["details"];
  return Array.isArray(details) && details.length <= DETAILS_MAX && details.every(isDetail);
}

function isOldReport(r: unknown): r is OldReport {
  if (!isFields(r) || !VERSIONS.includes(r["v"])) return false;
  if (!BASE58.test(r["genesis"] as string) || !walletBytes(r["key"]) || !BASE58.test(r["blockhash"] as string) || !HEX32.test(r["stateRoot"] as string)) return false;
  const { slot, since, from, checked, at, solana, software } = r;
  if (!isCount(slot) || !isCount(since) || !isCount(from) || !isCount(checked) || !isCount(at)) return false;
  if (from > slot || checked !== slot - from) return false;
  if (solana !== undefined && !(isCount(solana) && solana <= slot)) return false;
  if (typeof software !== "string" || software.length > 64) return false;
  return answersOk(r, from) && toldInWordsOk(r);
}

export function parseOldReport(message: unknown): OldReport | null {
  const report = bodyOf(message);
  return isOldReport(report) ? report : null;
}

export const isFixedShape = (r: OldReport): boolean => hasOnly(r, REPORT_FIELDS) && Software.safeParse(r.software).success;
