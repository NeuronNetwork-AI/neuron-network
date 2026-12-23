import { cardsFact } from "./cards.ts";
import type { ChainModel } from "./chainModels.ts";
import type { Checker } from "./checker.ts";
import type { Row } from "./listRows.ts";
import { answersText, modelsText } from "./modelAnswers.ts";
import type { Pending } from "./operatorList.ts";
import { oddText, resultOf } from "./reportResult.ts";
import { grouped } from "./wording.ts";
import type { Writer } from "./writer.ts";

const MINUTE_MS = 60_000;
const RECONNECTING = "Reconnecting after an update";

export type Fact = readonly [name: string, value: string];

export type FactSources = {
  readonly shownAt: number;
  readonly models: readonly ChainModel[];
};

export function ago(milliseconds: number): string {
  const minutes = Math.floor(milliseconds / MINUTE_MS);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} days ago`;
}

function dayOf(iso: string): string {
  const format = { month: "short", day: "numeric", year: "numeric" } as const;
  return new Date(iso).toLocaleDateString("en-US", format);
}

function factIfKnown(name: string, value: string | null): readonly Fact[] {
  return value ? [[name, value]] : [];
}

function pendingFacts({ since }: Pending): readonly Fact[] {
  return [["Status", "Pending"], ...factIfKnown("Since", since && dayOf(since))];
}

function writerStatus({ reconnecting, out }: Writer): string {
  if (reconnecting) return RECONNECTING;
  return out ? "Out after three wrong answers" : "Taking work";
}

function writerFacts(writer: Writer): readonly Fact[] {
  return [
    ...factIfKnown("GPUs", writer.cards ? cardsFact(writer) : null),
    ["Answers written", grouped(writer.written)],
    ["Late", grouped(writer.late)],
    ["Wrong", grouped(writer.wrong)],
    ["Status", writerStatus(writer)],
  ];
}

function resultFact(checker: Checker): Fact {
  const { text, block, note } = resultOf(checker);
  return ["Its result", `${text} at block ${grouped(block)}${note ? ` (${note})` : ""}`];
}

function checkerFacts(checker: Checker, { shownAt, models }: FactSources): readonly Fact[] {
  const { first, last, checked, answers, solana } = checker;
  return [
    ...factIfKnown("Status", checker.reconnecting ? RECONNECTING : null),
    ["Reporting since", dayOf(first)],
    ["Last report", ago(shownAt - Date.parse(last))],
    ["Blocks run again", grouped(checked)],
    ...factIfKnown("Answers", answersText(answers)),
    ...factIfKnown("Models", modelsText(answers, models)),
    resultFact(checker),
    ...factIfKnown("Odd one out", oddText(checker)),
    ["Solana", solana === null ? "Not compared" : `Matches at block ${grouped(solana)}`],
  ];
}

export function factsOf(row: Row, sources: FactSources): readonly Fact[] {
  if (row.kind === "pending") return pendingFacts(row.pending);
  if (row.kind === "writer") return writerFacts(row.writer);
  return checkerFacts(row.checker, sources);
}
