import { isCount, isText, parseEach } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";

export type ChainBlock = readonly [slot: number, transactions: number];

export type MathSample = {
  readonly word: string;
  readonly x: readonly number[];
  readonly col: readonly number[];
  readonly litColumn: number;
  readonly sum: number;
  readonly patch: readonly (readonly number[])[];
};

export type ZoomData = {
  readonly blocks: readonly ChainBlock[];
  readonly math: MathSample;
};

const numbers = (value: unknown): number[] | null =>
  parseEach(value, (item) => (isCount(item) ? item : null));

function parseBlock(value: unknown): ChainBlock | null {
  const [slot, transactions] = numbers(value) ?? [];
  return slot === undefined || transactions === undefined ? null : [slot, transactions];
}

function parseMath(value: unknown): MathSample | null {
  if (!isRecord(value)) return null;
  const { word, col_index: litColumn, sum } = value;
  const x = numbers(value["x"]);
  const col = numbers(value["col"]);
  const patch = parseEach(value["patch"], numbers);
  if (!isText(word) || !isCount(litColumn) || !isCount(sum)) return null;
  return x && col && patch?.length ? { word, x, col, litColumn, sum, patch } : null;
}

export function parseZoomData(value: unknown): ZoomData | null {
  if (!isRecord(value)) return null;
  const blocks = parseEach(value["blocks"], parseBlock);
  const math = parseMath(value["math"]);
  return blocks?.length && math ? { blocks, math } : null;
}
