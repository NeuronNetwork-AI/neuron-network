import { isText, parseEach } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";

export function isNatural(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

export function naturalOr<Fallback>(value: unknown, fallback: Fallback): number | Fallback | null {
  if (value === undefined || value === null) return fallback;
  return isNatural(value) ? value : null;
}

export function textOr<Fallback>(value: unknown, fallback: Fallback): string | Fallback | null {
  if (value === undefined || value === null) return fallback;
  return isText(value) ? value : null;
}

export function listOrNone<Item>(
  list: unknown,
  parse: (item: unknown) => Item | null,
): Item[] | null {
  return list === undefined || list === null ? [] : parseEach(list, parse);
}

export function parseText(value: unknown): string | null {
  return isText(value) ? value : null;
}

export function parseNatural(value: unknown): number | null {
  return isNatural(value) ? value : null;
}

export function valueOf(result: unknown): unknown {
  return isRecord(result) ? result["value"] : undefined;
}

type Parsed<Shape> = { readonly [Key in keyof Shape]: Exclude<Shape[Key], null> };

export function allRead<Shape extends Readonly<Record<string, unknown>>>(
  shape: Shape,
): shape is Shape & Parsed<Shape> {
  return Object.values(shape).every((value) => value !== null);
}
