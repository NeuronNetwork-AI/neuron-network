import { cardsFact } from "./cards.ts";
import type { ChainModel } from "./chainModels.ts";
import type { Checker } from "./checker.ts";
import type { Row } from "./listRows.ts";
import { answersText, modelsText } from "./modelAnswers.ts";
import type { Pending } from "./operatorList.ts";
import { oddText, resultOf } from "./reportResult.ts";
import { writtenModels } from "./rowModels.ts";
import { grouped } from "./wording.ts";
import { versionFact } from "./version.ts";
import type { Writer } from "./writer.ts";

const RECONNECTING = "Reconnecting after an update";

export type Fact = readonly [name: string, value: string];

export type FactSources = {
  readonly models: readonly ChainModel[];
};

function dayOf(iso: string): string {
  const format = { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" } as const;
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

function writerFacts(writer: Writer, { models }: FactSources): readonly Fact[] {
  return [
    ...factIfKnown("GPUs", writer.cards ? cardsFact(writer) : null),
    ...factIfKnown("Writes with", writtenModels(writer, models)),
    ["Answers written", grouped(writer.written)],
    ["Late", grouped(writer.late)],
    ["Wrong", grouped(writer.wrong)],
    ["Version", versionFact(writer)],
    ["Status", writerStatus(writer)],
  ];
}

function resultFact(checker: Checker): Fact {
  const { text, block, note } = resultOf(checker);
  const where = block === null ? "" : ` at block ${grouped(block)}`;
  return ["Its result", `${text}${where}${note ? ` (${note})` : ""}`];
}

function linkText(linked: boolean | null): string | null {
  if (linked === null) return null;
  return linked ? "Linked" : "Not linked";
}

function checkerFacts(checker: Checker, { models }: FactSources): readonly Fact[] {
  const { first, last, checked, answers, solana } = checker;
  return [
    ["Reporting since", dayOf(first)],
    ...factIfKnown("Wallet", linkText(checker.linked)),
    ["Last report", dayOf(last)],
    ["Blocks run again", grouped(checked)],
    ...factIfKnown("Answers", answersText(answers)),
    ...factIfKnown("Models", modelsText(answers, models)),
    ["Version", versionFact(checker)],
    resultFact(checker),
    ...factIfKnown("Odd one out", oddText(checker)),
    ["Solana", solana === null ? "Not compared" : `Matches at block ${grouped(solana)}`],
  ];
}

function bothFacts(row: Extract<Row, { kind: "both" }>, sources: FactSources): readonly Fact[] {
  const checking = checkerFacts(row.checker, sources).filter(([name]) => name !== "Version");
  return [...writerFacts(row.writer, sources), ...checking];
}

export function factsOf(row: Row, sources: FactSources): readonly Fact[] {
  if (row.kind === "pending") return pendingFacts(row.pending);
  if (row.kind === "writer") return writerFacts(row.writer, sources);
  if (row.kind === "both") return bothFacts(row, sources);
  return checkerFacts(row.checker, sources);
}
