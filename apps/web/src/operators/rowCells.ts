import { cardsText } from "./cards.ts";
import type { ChainModel } from "./chainModels.ts";
import type { Checker } from "./checker.ts";
import type { Row } from "./listRows.ts";
import { answersText, recordedText } from "./modelAnswers.ts";
import { resultOf } from "./reportResult.ts";
import type { ResultKind } from "./reportResult.ts";
import { grouped } from "./wording.ts";
import type { Writer } from "./writer.ts";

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

function writerWork(writer: Writer): Work {
  const { written, cards } = writer;
  return { total: `${grouped(written)} answers`, lines: cards ? [cardsText(writer)] : [] };
}

function bothWork(writer: Writer, checker: Checker, models: readonly ChainModel[]): Work {
  const [written, checked] = [writerWork(writer), checkerWork(checker, models)];
  return { ...written, lines: [...written.lines, checked.total, ...checked.lines] };
}

export function workOf(row: Row, models: readonly ChainModel[]): Work | null {
  if (row.kind === "pending") return null;
  if (row.kind === "checker") return checkerWork(row.checker, models);
  if (row.kind === "both") return bothWork(row.writer, row.checker, models);
  return writerWork(row.writer);
}

function mark(text: string, kind: ResultKind): Mark {
  return { text, kind, lines: [] };
}

function writerMark(writer: Writer): Mark {
  if (writer.reconnecting) return mark("Reconnecting", "reconnecting");
  return writer.out
    ? mark("Out after three wrong answers", "differs")
    : mark("Taking work", "same");
}

function bothMark(writer: Writer, checker: Checker): Mark {
  const checked = checkerMark(checker);
  return checked.kind === "differs" || checked.kind === "unable" ? checked : writerMark(writer);
}

function checkerMark(checker: Checker): Mark {
  const { text, kind, block, note } = resultOf(checker);
  if (kind === "unable" && note) return { text, kind, lines: [note] };
  if (block === null || !checker.verdict || checker.verdict.kind === "alone")
    return mark(text, kind);
  const lines = [`at block ${grouped(block)}`, ...(note ? [note] : [])];
  return { text, kind, lines };
}

export function markOf(row: Row): Mark {
  if (row.kind === "pending") return mark("Pending", "joining");
  if (row.kind === "checker") return checkerMark(row.checker);
  if (row.kind === "both") return bothMark(row.writer, row.checker);
  return writerMark(row.writer);
}
