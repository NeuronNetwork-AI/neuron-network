import { isCount, isText } from "../../server/parseFields.ts";

export const textOrNull = (value: unknown): string | null =>
  isText(value) && value ? value : null;

export const textOr = (value: unknown, missing: string): string =>
  isText(value) ? value : missing;

export const countOrNull = (value: unknown): number | null => (isCount(value) ? value : null);

export const countOr = (value: unknown, missing: number): number =>
  isCount(value) ? value : missing;

export function listOf<Item>(value: unknown, parse: (item: unknown) => Item | null): Item[] {
  if (!Array.isArray(value)) return [];
  const items: unknown[] = value;
  return items.map(parse).filter((item) => item !== null);
}

export const textsIn = (value: unknown): string[] =>
  listOf(value, (item) => (isText(item) ? item : null));
