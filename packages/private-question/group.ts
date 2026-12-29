import { PrivateQuestionError } from "./errors.ts";
import type { Bytes } from "./bytes.ts";

export type ApprovedMachine = { readonly id: string; readonly key: Bytes };

const SMALLEST_GROUP = 8;
const LARGEST_GROUP = 20;

const randomRank = (): bigint => crypto.getRandomValues(new BigUint64Array(1))[0] ?? 0n;
const byRank = (one: { rank: bigint }, other: { rank: bigint }): number => (one.rank < other.rank ? -1 : 1);

export function pickGroup(machines: readonly ApprovedMachine[]): ApprovedMachine[] {
  const distinct = new Set(machines.map(({ id }) => id));
  if (distinct.size !== machines.length) throw new PrivateQuestionError("machine-listed-twice");
  if (machines.length < SMALLEST_GROUP) throw new PrivateQuestionError("too-few-machines");
  return machines
    .map((machine) => ({ machine, rank: randomRank() }))
    .sort(byRank)
    .slice(0, LARGEST_GROUP)
    .map(({ machine }) => machine);
}
