import { isText } from "../../server/parseFields.ts";

const TYPED_MAX = 50;

export function parseTyped(saved: string | null): string[] {
  try {
    const list: unknown = JSON.parse(saved || "[]");
    return Array.isArray(list) ? list.filter(isText).slice(-TYPED_MAX) : [];
  } catch {
    return [];
  }
}

export function remembered(typed: readonly string[], text: string): string[] {
  const next = typed.at(-1) === text ? typed : [...typed, text];
  return next.slice(-TYPED_MAX);
}
