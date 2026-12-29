import { isRecord } from "../../server/records.ts";
import { allRead, isNatural, naturalOr, parseNatural, parseText, textOr } from "../rpc/shapes.ts";

export type Slots = readonly [first: number, last: number];

export type Turn = {
  readonly n: number;
  readonly who: string;
  readonly name: string;
  readonly line: string;
  readonly slots: Slots | undefined;
  readonly answerSlot: number | undefined;
  readonly stepTxs: number;
  readonly promptTx: string | undefined;
  readonly session: string | undefined;
};

const LONGEST_TURN = 500;

function parseSlots(slots: unknown): Slots | undefined | null {
  if (slots === undefined || slots === null) return undefined;
  if (!Array.isArray(slots)) return null;
  const [first, last]: unknown[] = slots;
  if (!isNatural(first) || !isNatural(last)) return null;
  if (last < first) return null;
  return last - first <= LONGEST_TURN ? [first, last] : undefined;
}

export function parseTurn(turn: unknown): Turn | null {
  if (!isRecord(turn)) return null;
  const shape = {
    n: parseNatural(turn["n"]),
    who: parseText(turn["who"]),
    name: parseText(turn["name"]),
    line: textOr(turn["line"], ""),
    slots: parseSlots(turn["slots"]),
    answerSlot: naturalOr(turn["answerSlot"], undefined),
    stepTxs: naturalOr(turn["stepTxs"], 0),
    promptTx: textOr(turn["promptTx"], undefined),
    session: textOr(turn["session"], undefined),
  };
  return allRead(shape) ? shape : null;
}
