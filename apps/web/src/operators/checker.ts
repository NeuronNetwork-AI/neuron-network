import { isRecord } from "../server/records.ts";
import type { JsonRecord } from "../server/records.ts";
import { booleanOr, listIn, numberOr } from "./fields.ts";

export type Answers =
  | { readonly checked: boolean }
  | {
      readonly mode: string;
      readonly seen: number;
      readonly run: number;
      readonly taken: number;
      readonly recorded: readonly string[];
    };

export type Verdict = {
  readonly slot: number;
  readonly kind: string;
  readonly agree: number;
};

export type Fault = {
  readonly slot: number;
  readonly reason: string;
};

export type OddBlocks = {
  readonly at: readonly number[];
  readonly after: number;
};

export type Checker = {
  readonly key: string;
  readonly first: string;
  readonly last: string;
  readonly active: boolean;
  readonly slot: number;
  readonly checked: number;
  readonly agrees: boolean | null;
  readonly disagrees: number | null;
  readonly fault: Fault | null;
  readonly solana: number | null;
  readonly answers: Answers | null;
  readonly verdict: Verdict | null;
  readonly odd: OddBlocks;
  readonly reconnecting: boolean;
};

function parseAnswers(answers: unknown): Answers | null {
  if (!isRecord(answers)) return null;
  const { mode, checked, seen, run, taken, recorded } = answers;
  if (typeof mode !== "string") return { checked: checked === true };
  return {
    mode,
    seen: numberOr(seen, 0),
    run: numberOr(run, 0),
    taken: numberOr(taken, 0),
    recorded: listIn(recorded).filter((address) => typeof address === "string"),
  };
}

function parseVerdict(verdict: unknown): Verdict | null {
  if (!isRecord(verdict)) return null;
  const { slot, kind, agree } = verdict;
  if (typeof slot !== "number" || typeof kind !== "string") return null;
  return { slot, kind, agree: numberOr(agree, 0) };
}

function parseFault(fault: unknown): Fault | null {
  if (!isRecord(fault)) return null;
  const { slot, reason } = fault;
  if (typeof slot !== "number" || typeof reason !== "string") return null;
  return { slot, reason };
}

function parseOdd(odd: unknown): OddBlocks {
  const { at, after } = isRecord(odd) ? odd : {};
  return { at: listIn(at).filter((slot) => typeof slot === "number"), after: numberOr(after, 0) };
}

function identityOf({ key, first, last, slot, checked }: JsonRecord) {
  if (typeof key !== "string" || typeof first !== "string" || typeof last !== "string") return null;
  if (typeof slot !== "number" || typeof checked !== "number") return null;
  return { key, first, last, slot, checked };
}

export function parseChecker(checker: unknown): Checker | null {
  if (!isRecord(checker)) return null;
  const identity = identityOf(checker);
  if (!identity) return null;
  return {
    ...identity,
    active: booleanOr(checker["active"], false),
    agrees: booleanOr(checker["agrees"], null),
    disagrees: numberOr(checker["disagrees"], null),
    fault: parseFault(checker["fault"]),
    solana: numberOr(checker["solana"], null),
    answers: parseAnswers(checker["answers"]),
    verdict: parseVerdict(checker["verdict"]),
    odd: parseOdd(checker["odd"]),
    reconnecting: checker["reconnecting"] === true,
  };
}
