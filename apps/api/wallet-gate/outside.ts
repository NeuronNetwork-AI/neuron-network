export type Log = (line: string) => void;
export type Fetch = typeof globalThis.fetch;

export const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export const fieldOf = (value: unknown, name: string): unknown => (typeof value === "object" && value !== null ? (value as Record<string, unknown>)[name] : undefined);

export function listOf(value: unknown, name: string): unknown[] {
  if (!Array.isArray(value)) throw new TypeError(`${name} is not iterable`);
  return value;
}

export const messageOf = (error: unknown): unknown => fieldOf(error, "message");
