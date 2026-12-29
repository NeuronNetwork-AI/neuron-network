export type Fields = Record<string, unknown>;

export const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const HEX32 = /^[0-9a-f]{64}$/;

export const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
export const isCount = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
export const hasOnly = (value: Fields, names: readonly string[]): boolean => Object.keys(value).every((name) => names.includes(name));
