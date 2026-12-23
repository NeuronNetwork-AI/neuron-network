import { type Fetch, fieldOf } from "./outside.ts";

const ANSWER_MS = 8000;
const MAX_DECIMALS = 18;

export type Price = { usd: number; decimals: number };

const isPrice = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;
const isDecimals = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_DECIMALS;

export async function tokenPrice(url: string, mint: string, { fetch = globalThis.fetch }: { fetch?: Fetch } = {}): Promise<Price> {
  const r = await fetch(`${url}?ids=${mint}`, { signal: AbortSignal.timeout(ANSWER_MS) });
  if (!r.ok) throw new Error(`the price service answered ${r.status}`);
  const found = fieldOf(await r.json(), mint);
  const usd = fieldOf(found, "usdPrice");
  const decimals = fieldOf(found, "decimals");
  if (!isPrice(usd) || !isDecimals(decimals)) throw new Error("the price service has no price for this token");
  return { usd, decimals };
}
