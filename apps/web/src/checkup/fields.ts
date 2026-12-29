import { isCount, isText } from "../server/parseFields.ts";

export function isFlag(value: unknown): value is boolean {
  return typeof value === "boolean";
}

export function isCountOrNothing(value: unknown): value is number | null | undefined {
  return value === null || value === undefined || isCount(value);
}

export function areTexts<Key extends string>(
  record: Record<string, unknown>,
  keys: readonly Key[],
): record is Record<string, unknown> & Record<Key, string> {
  return keys.every((key) => isText(record[key]));
}
