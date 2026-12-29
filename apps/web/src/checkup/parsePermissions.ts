import { isCount, isText, isTextOrNothing } from "../server/parseFields.ts";
import { isRecord } from "../server/records.ts";
import { areTexts, isCountOrNothing, isFlag } from "./fields.ts";
import type { Closer, Delegate, Handover } from "./report.ts";

const DELEGATE_TEXTS = ["account", "program", "mint", "delegate", "allowed", "balance"] as const;

function parseSince(value: unknown): Delegate["since"] {
  if (!isRecord(value)) return null;
  const { at } = value;
  return { at: isCount(at) ? at : null };
}

export function parseDelegate(value: unknown): Delegate | null {
  if (!isRecord(value) || !areTexts(value, DELEGATE_TEXTS)) return null;
  const { account, program, mint, delegate, allowed, balance, decimals, any, covers } = value;
  if (!isCount(decimals) || !isFlag(any) || !isFlag(covers)) return null;
  const amounts = { allowed, balance, decimals, any, covers };
  return { account, program, mint, delegate, ...amounts, since: parseSince(value["since"]) };
}

export function parseCloser(value: unknown): Closer | null {
  if (!isRecord(value) || !areTexts(value, ["mint", "closer"])) return null;
  const { mint, closer, native, lamports } = value;
  if (!isFlag(native) || !isTextOrNothing(lamports)) return null;
  return { mint, closer, native, lamports: lamports ?? null };
}

export type AnyHandover = Handover & { readonly type: string };

export function parseHandover(value: unknown): AnyHandover | null {
  if (!isRecord(value) || !areTexts(value, ["type", "to", "sig"])) return null;
  const { type, to, sig, time, mint, mineAgain } = value;
  if (!isCountOrNothing(time) || !isTextOrNothing(mint)) return null;
  const isMine = isFlag(mineAgain) && mineAgain;
  return { type, to, sig, time: time ?? null, mint: isText(mint) ? mint : null, mineAgain: isMine };
}
