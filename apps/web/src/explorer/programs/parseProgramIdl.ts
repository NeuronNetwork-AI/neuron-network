import { parseListIfAny, parseName } from "../../idl/names.ts";
import { isText } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import { toHex } from "../bytes/encodings.ts";
import { allRead, parseNatural } from "../rpc/shapes.ts";
import { parseFieldList } from "./idlType.ts";
import type { IdlField } from "./idlType.ts";

export type Variant = { readonly name: string; readonly fields: readonly IdlField[] | "unit" };

export type TypeShape =
  | { readonly kind: "struct"; readonly fields: readonly IdlField[] }
  | { readonly kind: "enum"; readonly variants: readonly Variant[] };

export type InstructionShape = {
  readonly name: string;
  readonly args: readonly IdlField[];
  readonly accountNames: readonly string[];
};

export type ProgramIdl = {
  readonly address: string;
  readonly types: ReadonlyMap<string, TypeShape>;
  readonly instructions: ReadonlyMap<string, InstructionShape>;
  readonly accounts: ReadonlyMap<string, string>;
  readonly events: ReadonlyMap<string, string>;
};

function discriminator(item: unknown): string | null {
  if (!isRecord(item) || !Array.isArray(item["discriminator"])) return null;
  const bytes = item["discriminator"].map(parseNatural).filter((byte) => byte !== null);
  return bytes.length === 8 ? toHex(Uint8Array.from(bytes)) : null;
}

function parseInstructionShape(item: unknown): readonly [string, InstructionShape] | null {
  const key = discriminator(item);
  if (key === null || !isRecord(item)) return null;
  const shape = {
    name: parseName(item),
    args: parseFieldList(item["args"]),
    accountNames: parseListIfAny(item["accounts"], parseName),
  };
  return allRead(shape) ? [key, shape] : null;
}

function parseTagged(item: unknown): readonly [string, string] | null {
  const key = discriminator(item);
  const name = parseName(item);
  return key === null || name === null ? null : [key, name];
}

function parseVariant(variant: unknown): Variant | null {
  const name = parseName(variant);
  if (name === null || !isRecord(variant)) return null;
  const fields = variant["fields"] === undefined ? "unit" : parseFieldList(variant["fields"]);
  return fields && { name, fields };
}

function parseShape(type: unknown): TypeShape | null {
  if (!isRecord(type)) return null;
  if (type["kind"] === "enum") {
    const variants = parseListIfAny(type["variants"], parseVariant);
    return variants && { kind: "enum", variants };
  }
  const fields = parseFieldList(type["fields"]);
  return isText(type["kind"]) && fields ? { kind: "struct", fields } : null;
}

function parseDefinition(item: unknown): readonly [string, TypeShape] | null {
  const name = parseName(item);
  const shape = isRecord(item) ? parseShape(item["type"]) : null;
  return name === null || !shape ? null : [name, shape];
}

export function parseProgramIdl(idl: unknown): ProgramIdl | null {
  if (!isRecord(idl) || !isText(idl["address"])) return null;
  const lists = {
    types: parseListIfAny(idl["types"], parseDefinition),
    instructions: parseListIfAny(idl["instructions"], parseInstructionShape),
    accounts: parseListIfAny(idl["accounts"], parseTagged),
    events: parseListIfAny(idl["events"], parseTagged),
  };
  if (!allRead(lists)) return null;
  return {
    address: idl["address"],
    types: new Map(lists.types),
    instructions: new Map(lists.instructions),
    accounts: new Map(lists.accounts),
    events: new Map(lists.events),
  };
}
