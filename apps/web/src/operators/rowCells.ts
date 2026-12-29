import { cardsText } from "./cards.ts";
import type { ChainModel } from "./chainModels.ts";
import type { Checker } from "./checker.ts";
import type { Row } from "./listRows.ts";
import { answersText, recordedText } from "./modelAnswers.ts";
import { resultOf } from "./reportResult.ts";
import type { ResultKind } from "./reportResult.ts";
import { grouped } from "./wording.ts";

export type Work = {
  readonly total: string;
  readonly lines: readonly string[];
};

export type Mark = {
  readonly text: string;
  readonly kind: ResultKind;
  readonly lines: readonly string[];
};

function checkerWork({ checked, answers }: Checker, models: readonly ChainModel[]): Work {
  const lines = [answersText(answers), recordedText(answers, models)];
  return { total: `${grouped(checked)} blocks`, lines: lines.filter((line) => line !== null) };
}

export function workOf(row: Row, models: readonly ChainModel[]): Work | null {
  if (row.kind === "pending") return null;
  if (row.kind === "checker") return checkerWork(row.checker, models);
  const { written, cards } = row.writer;
  return { total: `${grouped(written)} answers`, lines: cards ? [cardsText(row.writer)] : [] };
}

function mark(text: string, kind: ResultKind): Mark {
  return { text, kind, lines: [] };
}

function checkerMark(checker: Checker): Mark {
  const { text, kind, block, note } = resultOf(checker);
  if (kind === "unable" && note) return { text, kind, lines: [note] };
  if (!checker.verdict || checker.verdict.kind === "alone") return mark(text, kind);
  const lines = [`at block ${grouped(block)}`, ...(note ? [note] : [])];
  return { text, kind, lines };
}

export function markOf(row: Row): Mark {
  if (row.kind === "pending") return mark("Pending", "joining");
  const operator = row.kind === "writer" ? row.writer : row.checker;
  if (operator.reconnecting) return mark("Reconnecting", "reconnecting");
  if (row.kind === "checker") return checkerMark(row.checker);
  return row.writer.out
    ? mark("Out after three wrong answers", "differs")
    : mark("Taking work", "same");
}
