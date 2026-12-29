import { PrivateQuestionError } from "./errors.ts";
import type { Bytes } from "./bytes.ts";
import { toBase64 } from "./bytes.ts";

export type ApprovedMachine = { readonly id: string; readonly key: Bytes };

export const SMALLEST_GROUP = 8;
export const LARGEST_GROUP = 20;

const randomRank = (): bigint => crypto.getRandomValues(new BigUint64Array(1))[0] ?? 0n;
const byRank = (one: { rank: bigint }, other: { rank: bigint }): number => (one.rank < other.rank ? -1 : 1);

const haveNoDouble = (values: readonly string[]): boolean => new Set(values).size === values.length;

export function inRandomOrder(machines: readonly ApprovedMachine[]): ApprovedMachine[] {
  const areDistinct = haveNoDouble(machines.map(({ id }) => id)) && haveNoDouble(machines.map(({ key }) => toBase64(key)));
  if (!areDistinct) throw new PrivateQuestionError("machine-listed-twice");
  return machines
    .map((machine) => ({ machine, rank: randomRank() }))
    .sort(byRank)
    .map(({ machine }) => machine);
}
