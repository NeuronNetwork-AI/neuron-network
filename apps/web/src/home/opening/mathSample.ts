import { isCount, isText, parseEach } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";

export type MathSample = {
  readonly word: string;
  readonly inputs: readonly number[];
  readonly column: readonly number[];
  readonly sum: number;
};

const numbers = (value: unknown): number[] | null =>
  parseEach(value, (item) => (isCount(item) ? item : null));

export function parseMathSample(value: unknown): MathSample | null {
  if (!isRecord(value) || !isRecord(value["math"])) return null;
  const { word, sum, x, col } = value["math"];
  const inputs = numbers(x);
  const column = numbers(col);
  if (!isText(word) || !isCount(sum)) return null;
  return inputs && column ? { word, inputs, column, sum } : null;
}
