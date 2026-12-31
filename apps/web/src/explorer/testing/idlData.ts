import { readFileSync } from "node:fs";
import path from "node:path";
import { parseProgramIdl } from "../programs/parseProgramIdl.ts";
import type { ProgramIdl } from "../programs/parseProgramIdl.ts";
import type { IdlField, IdlType } from "../programs/idlType.ts";
import { ascii, filled, key, u16, u32, u64, u8 } from "./bytes.ts";
import { OLD_EXPLORER } from "./fakeNode.ts";

export const SHOWN = ["allowance", "bridge", "receipts", "settlement"] as const;

export function idlOf(program: (typeof SHOWN)[number]): ProgramIdl {
  const file = path.join(OLD_EXPLORER, `idl/neuron_${program}.json`);
  const idl = parseProgramIdl(JSON.parse(readFileSync(file, "utf8")));
  if (!idl) throw new Error(`cannot read the IDL of ${program}`);
  return idl;
}

const PRIMITIVES: Readonly<Record<string, readonly number[]>> = {
  bool: u8(1),
  u8: u8(3),
  u16: u16(700),
  u32: u32(70_000),
  u64: u64(1_800_000_000n),
  i64: u64(1_700_000_000n),
  pubkey: key(7),
  bytes: [...u32(2), 9, 9],
  string: [...u32(2), ...ascii("hi")],
};

function sample(type: IdlType, idl: ProgramIdl): number[] {
  if (type.kind === "primitive") return [...(PRIMITIVES[type.name] ?? [])];
  if (type.kind === "array") {
    if (type.item.kind === "primitive" && type.item.name === "u8") return filled(type.length, 5);
    return Array.from({ length: type.length }, () => sample(type.item, idl)).flat();
  }
  if (type.kind === "vec") return [...u32(1), ...sample(type.item, idl)];
  if (type.kind === "option") return [1, ...sample(type.item, idl)];
  if (type.kind !== "defined") return [];
  const shape = idl.types.get(type.name);
  return shape?.kind === "struct" ? sampleFields(shape.fields, idl) : [1];
}

export function sampleFields(fields: readonly IdlField[], idl: ProgramIdl): number[] {
  return fields.flatMap((field) => sample(field.type, idl));
}

export function typeFields(name: string, idl: ProgramIdl): readonly IdlField[] {
  const shape = idl.types.get(name);
  return shape?.kind === "struct" ? shape.fields : [];
}

export function fromHex(text: string): number[] {
  return Array.from({ length: text.length / 2 }, (_, i) =>
    Number.parseInt(text.slice(i * 2, i * 2 + 2), 16),
  );
}
