import { isCount, isText } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import type { JsonRecord } from "../../server/records.ts";

export type Reply = {
  readonly reply: string;
  readonly tokens: number | undefined;
  readonly steps: number | undefined;
  readonly slots: readonly number[] | undefined;
  readonly ms: number | undefined;
  readonly ended: string | undefined;
  readonly session: string | undefined;
  readonly promptTx: string | undefined;
  readonly answerSlot: number | undefined;
};

export type KeptTurn = Reply & {
  readonly turn: number;
  readonly text: string;
};

export const textOr = <Other>(value: unknown, other: Other) => (isText(value) ? value : other);

export const countOr = <Other>(value: unknown, other: Other) => (isCount(value) ? value : other);

function slotsOf(value: unknown): number[] | undefined {
  return Array.isArray(value) ? value.filter(isCount) : undefined;
}

export function replyFrom(fields: JsonRecord): Reply {
  return {
    reply: textOr(fields["reply"], ""),
    tokens: countOr(fields["tokens"], undefined),
    steps: countOr(fields["steps"], undefined),
    slots: slotsOf(fields["slots"]),
    ms: countOr(fields["ms"], undefined),
    ended: textOr(fields["ended"], undefined),
    session: textOr(fields["session"], undefined),
    promptTx: textOr(fields["promptTx"], undefined),
    answerSlot: countOr(fields["answerSlot"], undefined),
  };
}

export function parseKeptTurn(value: unknown): KeptTurn | null {
  if (!isRecord(value)) return null;
  const { turn, text } = value;
  return isCount(turn) && isText(text) ? { turn, text, ...replyFrom(value) } : null;
}
