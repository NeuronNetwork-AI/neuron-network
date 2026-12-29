import { isCount, isText } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import { countOr } from "../conversation/reply.ts";

const ENDS_TOO_SOON_MS = 60_000;

export type Pass = {
  readonly pass: string;
  readonly wallet: string;
  readonly until: number;
  readonly minUsd: number | null;
};

export function passFrom(value: unknown): Pass | null {
  if (!isRecord(value)) return null;
  const { pass, wallet, until, minUsd } = value;
  if (!isText(pass) || !isText(wallet) || !isCount(until)) return null;
  return { pass, wallet, until, minUsd: countOr(minUsd, null) || null };
}

export function usablePass(saved: string | null, now: number): Pass | null {
  try {
    const pass = passFrom(JSON.parse(saved || "null"));
    return pass && pass.until > now + ENDS_TOO_SOON_MS ? pass : null;
  } catch {
    return null;
  }
}
