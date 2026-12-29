import { PrivateQuestionError } from "./errors.ts";
import type { Bytes } from "./bytes.ts";
import { toBase64 } from "./bytes.ts";
import { shuffled } from "./shuffled.ts";

export type ApprovedMachine = { readonly id: string; readonly key: Bytes };

export const SMALLEST_GROUP = 8;
export const LARGEST_GROUP = 20;

const haveNoDouble = (values: readonly string[]): boolean => new Set(values).size === values.length;

export function inRandomOrder(machines: readonly ApprovedMachine[]): ApprovedMachine[] {
  const areDistinct = haveNoDouble(machines.map(({ id }) => id)) && haveNoDouble(machines.map(({ key }) => toBase64(key)));
  if (!areDistinct) throw new PrivateQuestionError("machine-listed-twice");
  return shuffled(machines);
}
