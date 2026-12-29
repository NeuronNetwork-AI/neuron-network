import type { ProgramEvent } from "./event.ts";
import type { Field } from "./value.ts";

export type InstructionAccount = { readonly key: string; readonly name: string | undefined };

export type Attestation = { readonly signer: string; readonly scheme: string };

export type Decoded = {
  readonly name: string;
  readonly plain: string | undefined;
  readonly isNeuron: boolean;
  readonly lane: boolean;
  readonly args: readonly Field[];
  readonly accounts: readonly InstructionAccount[];
  readonly event: ProgramEvent | undefined;
  readonly prompt: readonly number[] | undefined;
  readonly keep: number | undefined;
  readonly pq: Attestation | undefined;
  readonly opened: boolean;
};

export type Instruction = Decoded & { readonly programId: string; readonly label: string };

export function unnamed(keys: readonly string[]): InstructionAccount[] {
  return keys.map((key) => ({ key, name: undefined }));
}

export function named(
  keys: readonly string[],
  names: readonly string[],
  extra?: string,
): InstructionAccount[] {
  return keys.map((key, i) => ({ key, name: names[i] ?? extra }));
}

export function undecoded(keys: readonly string[]): Decoded {
  return {
    name: "unknown",
    plain: undefined,
    isNeuron: false,
    lane: false,
    args: [],
    accounts: unnamed(keys),
    event: undefined,
    prompt: undefined,
    keep: undefined,
    pq: undefined,
    opened: false,
  };
}
