import { ByteReader, readOrNull } from "../bytes/reader.ts";
import { toHex } from "../bytes/encodings.ts";
import type { LoadedProgram } from "../programs/loadPrograms.ts";
import { decodeFields } from "./borsh.ts";
import type { Field } from "./value.ts";

export type ProgramEvent = { readonly name: string; readonly fields: readonly Field[] };

export function structFields(
  program: LoadedProgram,
  typeName: string,
  data: Uint8Array,
): Field[] | null {
  const shape = program.types.get(typeName);
  if (shape?.kind !== "struct") return null;
  return readOrNull(() => decodeFields(new ByteReader(data), shape.fields, program.types));
}

export function decodeEvent(program: LoadedProgram, data: Uint8Array): ProgramEvent | undefined {
  const name = program.events.get(toHex(data.subarray(0, 8)));
  if (name === undefined) return undefined;
  const fields = structFields(program, name, data.subarray(8));
  return fields ? { name, fields } : undefined;
}
