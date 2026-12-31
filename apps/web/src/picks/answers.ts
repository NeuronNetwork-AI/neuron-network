import { isRecord } from "../server/records.ts";
import { parseSheet } from "./sheet.ts";
import type { Sheet } from "./sheet.ts";

export type Counts = {
  readonly sheets: number;
  readonly wallets: number;
};

export type Opening =
  | { readonly kind: "unknown" | "closed" }
  | { readonly kind: "open"; readonly counts: Counts | null };

export type Refused = {
  readonly kind: "refused";
  readonly isTimedOut: boolean;
  readonly message: string | null;
};

export type DealAnswer = { readonly kind: "dealt"; readonly sheet: Sheet } | Refused;
export type PrepareAnswer = { readonly kind: "to-sign"; readonly message: string } | Refused;
export type SubmitAnswer = { readonly kind: "taken"; readonly counts: Counts | null } | Refused;

function parseCounts(value: unknown): Counts | null {
  if (!isRecord(value)) return null;
  const { sheets, wallets } = value;
  if (typeof sheets !== "number" || typeof wallets !== "number" || sheets <= 0) return null;
  return { sheets, wallets };
}

export function parseOpening(answer: unknown): Opening {
  if (!isRecord(answer)) return { kind: "unknown" };
  const picks = answer["picks"];
  return picks ? { kind: "open", counts: parseCounts(picks) } : { kind: "closed" };
}

function refusalIn(answer: unknown): Refused {
  const { error, message } = isRecord(answer) ? answer : {};
  return {
    kind: "refused",
    isTimedOut: error === "sheet",
    message: typeof message === "string" && message !== "" ? message : null,
  };
}

export function parseDeal(answer: unknown): DealAnswer {
  const sheet = parseSheet(answer);
  return sheet ? { kind: "dealt", sheet } : refusalIn(answer);
}

export function parsePrepare(answer: unknown): PrepareAnswer {
  const message = isRecord(answer) ? answer["sign"] : null;
  if (typeof message !== "string" || message === "") return refusalIn(answer);
  return { kind: "to-sign", message };
}

export function parseSubmit(answer: unknown): SubmitAnswer {
  if (!isRecord(answer) || !answer["ok"]) return refusalIn(answer);
  return { kind: "taken", counts: parseCounts(answer) };
}
