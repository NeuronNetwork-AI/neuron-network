import type { Instruction } from "./instructionShape.ts";

export type Trust = {
  readonly failed: boolean;
  readonly slot: number | undefined;
  readonly keysFrom: number | undefined;
};

function chainChecked({ failed, slot, keysFrom }: Trust): boolean {
  if (!failed) return true;
  return keysFrom !== undefined && slot !== undefined && slot >= keysFrom;
}

export function attestations(
  instructions: readonly Instruction[],
  signers: readonly string[],
  trust: Trust,
): ReadonlyMap<string, string> {
  if (!chainChecked(trust)) return new Map();
  return new Map(
    instructions.flatMap(({ pq }) =>
      pq && signers.includes(pq.signer) ? [[pq.signer, pq.scheme] as const] : [],
    ),
  );
}
