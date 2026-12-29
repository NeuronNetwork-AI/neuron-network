import { counted } from "../words/counted.ts";

export const formatted = (count: number | undefined) => (count ?? 0).toLocaleString("en-US");

export const plural = (count: number | undefined, word: string) => counted(count ?? 0, word);

export const seconds = (ms: number | undefined) => ((ms ?? 0) / 1000).toFixed(1);

export const dollars = (value: number) => `$${Number.isInteger(value) ? value : value.toFixed(2)}`;
