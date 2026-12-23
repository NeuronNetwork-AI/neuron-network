import { shortAddress } from "../wallet/address.ts";
import type { Delegate, TokenNames } from "./report.ts";
import { amount, date, tokenName } from "./words.ts";

export function canMoveWords({ delegate, any, allowed, decimals }: Delegate): string {
  const what = any ? "any amount" : `up to ${amount(allowed, decimals)}`;
  return ` · ${shortAddress(delegate)} can move ${what}`;
}

function atRisk(delegate: Delegate, held: string): string {
  if (delegate.balance === "0") {
    return "The account is empty now, but anything that arrives in it can be taken.";
  }
  if (delegate.covers) return `${held}, and all of it can be taken.`;
  return `${held}, and up to ${amount(delegate.allowed, delegate.decimals)} can be taken.`;
}

export function heldWords(delegate: Delegate, tokens: TokenNames, isRemoved: boolean): string {
  const { balance, decimals, mint, since } = delegate;
  const held = `You hold ${amount(balance, decimals)} ${tokenName(mint, tokens)} in it`;
  const after = balance === "0" ? "The account is empty." : `${held}.`;
  const words = isRemoved ? after : atRisk(delegate, held);
  return since ? `${words} Given on ${date(since.at)}.` : words;
}
