import { isText, parseEach } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import { parseName } from "../../idl/names.ts";
import { isNatural } from "../rpc/shapes.ts";

export type IdlType =
  | { readonly kind: "primitive"; readonly name: string }
  | { readonly kind: "array"; readonly item: IdlType; readonly length: number }
  | { readonly kind: "vec" | "option"; readonly item: IdlType }
  | { readonly kind: "defined"; readonly name: string }
  | { readonly kind: "unsupported" };

export type IdlField = { readonly name: string; readonly type: IdlType };

const UNSUPPORTED: IdlType = { kind: "unsupported" };

function arrayType(array: unknown): IdlType {
  if (!Array.isArray(array)) return UNSUPPORTED;
  const [item, length]: unknown[] = array;
  return isNatural(length) ? { kind: "array", item: parseType(item), length } : UNSUPPORTED;
}

function definedType(defined: unknown): IdlType {
  const name = isText(defined) ? defined : parseName(defined);
  return name === null ? UNSUPPORTED : { kind: "defined", name };
}

export function parseType(type: unknown): IdlType {
  if (isText(type)) return { kind: "primitive", name: type };
  if (!isRecord(type)) return UNSUPPORTED;
  const { array, vec, option, defined } = type;
  if (array !== undefined) return arrayType(array);
  if (vec !== undefined) return { kind: "vec", item: parseType(vec) };
  if (option !== undefined) return { kind: "option", item: parseType(option) };
  return defined === undefined ? UNSUPPORTED : definedType(defined);
}

function parseField(field: unknown): IdlField | null {
  const name = parseName(field);
  if (name === null || !isRecord(field)) return null;
  return { name, type: parseType(field["type"]) };
}

export function parseFieldList(fields: unknown): IdlField[] | null {
  return fields === undefined ? [] : parseEach(fields, parseField);
}
