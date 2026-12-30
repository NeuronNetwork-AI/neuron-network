import { toHex } from "../bytes/encodings.ts";
import type { Programs } from "../programs/loadPrograms.ts";
import { structFields } from "./event.ts";
import type { Field } from "./value.ts";

export type NeuronAccount = {
  readonly program: string;
  readonly name: string;
  readonly fields: readonly Field[];
};

export function decodeNeuronAccount(
  owner: string,
  data: Uint8Array,
  programs: Programs,
): NeuronAccount | null {
  const program = programs.get(owner);
  if (!program || data.length < 8) return null;
  const name = program.accounts.get(toHex(data.subarray(0, 8)));
  if (name === undefined) return null;
  const fields = structFields(program, name, data.subarray(8));
  return fields && { program: program.label, name, fields };
}
