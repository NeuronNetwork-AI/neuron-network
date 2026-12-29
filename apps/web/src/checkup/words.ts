import { shortAddress } from "../wallet/address.ts";
import type { Moved, TokenNames } from "./report.ts";

const MINUTE = 60;
const HOUR = 3_600;
const DAY = 86_400;

const grouped = (count: number) => count.toLocaleString("en-US");

export function plural(count: number, one: string, many: string): string {
  return `${grouped(count)} ${count === 1 ? one : many}`;
}

export function times(count: number): string {
  if (count === 1) return "once";
  return count === 2 ? "twice" : `${grouped(count)} times`;
}

export function amount(raw: string | null, decimals: number | null): string {
  const places = decimals ?? 0;
  const digits = (raw || "0").replace(/^0+(?=\d)/, "");
  if (places === 0) return grouped(Number(digits));
  const padded = digits.padStart(places + 1, "0");
  const whole = grouped(Number(padded.slice(0, -places)));
  const fraction = padded.slice(-places).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

export function date(seconds: number | null): string {
  const shown = { month: "short", day: "numeric", year: "numeric" } as const;
  return new Date(Number(seconds) * 1000).toLocaleDateString("en-US", shown);
}

export function span(seconds: number): string {
  if (seconds < 90) return plural(Math.max(1, Math.round(seconds)), "second", "seconds");
  if (seconds < 5_400) return plural(Math.round(seconds / MINUTE), "minute", "minutes");
  if (seconds < 129_600) return plural(Math.round(seconds / HOUR), "hour", "hours");
  return plural(Math.round(seconds / DAY), "day", "days");
}

export function tokenName(mint: string | null, tokens: TokenNames): string {
  if (mint === "SOL") return "SOL";
  if (mint === null) return "";
  return tokens.get(mint) ?? shortAddress(mint);
}

export function movedWords({ asset, amount: raw, decimals }: Moved, tokens: TokenNames): string {
  return `${amount(raw, decimals)} ${tokenName(asset, tokens)}`;
}
