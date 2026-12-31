import { isText, parseEach } from "../../server/parseFields.ts";
import { isRecord } from "../../server/records.ts";
import { fromBase64 } from "../bytes/encodings.ts";
import { allRead, naturalOr, parseNatural, parseText, valueOf } from "./shapes.ts";

export type Account = {
  readonly owner: string;
  readonly lamports: number;
  readonly executable: boolean;
  readonly data: Uint8Array;
};

export type SignatureEntry = {
  readonly signature: string;
  readonly slot: number;
  readonly blockTime: number | undefined;
  readonly failure: string | undefined;
};

export function accountData(account: unknown): Uint8Array | null {
  if (!isRecord(account) || !Array.isArray(account["data"])) return null;
  const [encoded]: unknown[] = account["data"];
  return isText(encoded) ? fromBase64(encoded) : null;
}

export function parseAccount(account: unknown): Account | null {
  if (!isRecord(account)) return null;
  const shape = {
    owner: parseText(account["owner"]),
    lamports: parseNatural(account["lamports"]),
    executable: account["executable"] === true,
    data: accountData(account),
  };
  return allRead(shape) ? shape : null;
}

export function parseAccountInfo(result: unknown): Account | "absent" | null {
  const value = valueOf(result);
  return value === null ? "absent" : parseAccount(value);
}

export function parseHeads(result: unknown): (Uint8Array | null)[] | null {
  const value = valueOf(result);
  if (!Array.isArray(value)) return null;
  const accounts: unknown[] = value;
  return accounts.map(accountData);
}

function parseSignature(entry: unknown): SignatureEntry | null {
  if (!isRecord(entry)) return null;
  const shape = {
    signature: parseText(entry["signature"]),
    slot: parseNatural(entry["slot"]),
    blockTime: naturalOr(entry["blockTime"], undefined),
    failure: entry["err"] ? JSON.stringify(entry["err"]) : undefined,
  };
  return allRead(shape) ? shape : null;
}

export function parseSignatures(result: unknown): SignatureEntry[] | null {
  return parseEach(result, parseSignature);
}
