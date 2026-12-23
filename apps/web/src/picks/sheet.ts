import { isRecord } from "../server/records.ts";

export type StoryText = {
  readonly who: string;
  readonly name: string;
  readonly isNarration: boolean;
  readonly line: string;
};

export type SheetLine = StoryText & {
  readonly question: string;
  readonly exact: string;
  readonly before: readonly StoryText[];
};

export type Sheet = {
  readonly id: string;
  readonly lines: readonly SheetLine[];
};

const textOr = (value: unknown, otherwise: string) =>
  typeof value === "string" ? value : otherwise;

function parseStoryText(value: unknown): StoryText | null {
  if (!isRecord(value)) return null;
  const { who, name, kind, line } = value;
  if (typeof who !== "string" || typeof name !== "string" || typeof line !== "string") return null;
  return { who, name, line, isNarration: kind === "narration" };
}

function parseAll<Item>(values: unknown, parse: (value: unknown) => Item | null): Item[] | null {
  if (!Array.isArray(values)) return null;
  const items = values.map(parse).filter((item) => item !== null);
  return items.length === values.length ? items : null;
}

function parseLine(value: unknown): SheetLine | null {
  const text = parseStoryText(value);
  if (!text || !isRecord(value)) return null;
  const before = parseAll(value["before"], parseStoryText);
  if (!before) return null;
  const question = textOr(value["question"], "");
  return { ...text, before, question, exact: textOr(value["exact"], "") };
}

export function parseSheet(answer: unknown): Sheet | null {
  if (!isRecord(answer) || typeof answer["sheet"] !== "string") return null;
  const lines = parseAll(answer["lines"], parseLine);
  return lines && { id: answer["sheet"], lines };
}
