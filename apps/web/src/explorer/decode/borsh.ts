import { UnreadableBytes } from "../bytes/reader.ts";
import type { ByteReader } from "../bytes/reader.ts";
import type { IdlField, IdlType } from "../programs/idlType.ts";
import type { TypeShape, Variant } from "../programs/parseProgramIdl.ts";
import { decodePrimitive } from "./borshPrimitive.ts";
import { NONE, text } from "./value.ts";
import type { Field, Value } from "./value.ts";

export type Types = ReadonlyMap<string, TypeShape>;

function sequence(reader: ByteReader, item: IdlType, length: number, types: Types): Value {
  if (item.kind === "primitive" && item.name === "u8") {
    return { kind: "bytes", bytes: reader.bytes(length) };
  }
  if (length > reader.left) throw new UnreadableBytes("list longer than its data");
  const items = Array.from({ length }, () => decodeValue(reader, item, types));
  return { kind: "list", items };
}

function variantValue(reader: ByteReader, variant: Variant | undefined, types: Types): Value {
  if (!variant) return text("?");
  if (variant.fields === "unit") return text(variant.name);
  const fields = decodeFields(reader, variant.fields, types);
  return { kind: "struct", fields: [{ name: variant.name, value: { kind: "struct", fields } }] };
}

function defined(reader: ByteReader, name: string, types: Types): Value {
  const shape = types.get(name);
  if (!shape) throw new UnreadableBytes("unknown type");
  if (shape.kind === "enum") return variantValue(reader, shape.variants[reader.u8()], types);
  return { kind: "struct", fields: decodeFields(reader, shape.fields, types) };
}

export function decodeValue(reader: ByteReader, type: IdlType, types: Types): Value {
  switch (type.kind) {
    case "primitive":
      return decodePrimitive(reader, type.name);
    case "array":
      return sequence(reader, type.item, type.length, types);
    case "vec":
      return sequence(reader, type.item, reader.u32(), types);
    case "option":
      return reader.u8() ? decodeValue(reader, type.item, types) : NONE;
    case "defined":
      return defined(reader, type.name, types);
    case "unsupported":
      throw new UnreadableBytes("unsupported type");
  }
}

export function decodeFields(
  reader: ByteReader,
  fields: readonly IdlField[],
  types: Types,
): Field[] {
  return fields.map(({ name, type }) => ({ name, value: decodeValue(reader, type, types) }));
}
