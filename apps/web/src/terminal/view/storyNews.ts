import { isCount, isText } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import { countOr, textOr } from "../conversation/reply.ts";

const SHOWN_LINES = 2;

export type StoryLine = {
  readonly number: number;
  readonly who: string;
  readonly name: string;
  readonly line: string;
  readonly block: number;
};

export type StoryNews = {
  readonly lines: readonly StoryLine[];
  readonly block: number | null;
};

export const NO_NEWS: StoryNews = { lines: [], block: null };

function blockOf(turn: Record<string, unknown>): number {
  const slots: unknown[] = Array.isArray(turn["slots"]) ? turn["slots"] : [];
  return countOr(turn["answerSlot"], 0) || countOr(slots[1], 0);
}

function storyLine(value: unknown): StoryLine | null {
  if (!isRecord(value)) return null;
  const { line, n } = value;
  if (!isText(line) || !line) return null;
  const who = textOr(value["who"], "");
  const name = textOr(value["name"], "") || who;
  return { line, who, name, number: isCount(n) ? n : 0, block: blockOf(value) };
}

export function newsAfter(before: StoryNews, info: unknown): StoryNews {
  const turns: unknown[] = isRecord(info) && Array.isArray(info["turns"]) ? info["turns"] : [];
  const said = turns
    .map(storyLine)
    .filter((turn) => turn !== null)
    .toSorted((left, right) => right.number - left.number);
  const block = Math.max(0, ...said.map((turn) => turn.block));
  return {
    lines: said.length > 0 ? said.slice(0, SHOWN_LINES).toReversed() : before.lines,
    block: block || before.block,
  };
}
