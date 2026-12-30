import { toHex } from "../bytes/encodings.ts";
import { ByteReader, readOrNull } from "../bytes/reader.ts";
import type { LoadedProgram } from "../programs/loadPrograms.ts";
import { decodeFields } from "./borsh.ts";
import { decodeEvent } from "./event.ts";
import { named, undecoded } from "./instructionShape.ts";
import type { Decoded } from "./instructionShape.ts";

const EVENT_TAG = "e445a52e51cb9a1d";

export function decodeIdlInstruction(
  program: LoadedProgram,
  data: Uint8Array,
  keys: readonly string[],
): Decoded {
  const base = { ...undecoded(keys), isNeuron: true };
  const tag = toHex(data.subarray(0, 8));
  if (data.length >= 16 && tag === EVENT_TAG) {
    return { ...base, name: "event", event: decodeEvent(program, data.subarray(8)) };
  }
  const shape = program.instructions.get(tag);
  if (!shape) return base;
  const read = () => decodeFields(new ByteReader(data).skip(8), shape.args, program.types);
  return {
    ...base,
    name: shape.name,
    args: readOrNull(read) ?? [],
    accounts: named(keys, shape.accountNames),
  };
}
