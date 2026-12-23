import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { isRecord } from "../server/records.ts";

export type OldFix = {
  readonly decode: (text: string) => Uint8Array;
  readonly encode: (bytes: Uint8Array) => string;
  readonly isAddress: (text: string) => boolean;
  readonly revokeMessage: (owner: string, approvals: object, blockhash: string) => Uint8Array;
  readonly revokeTransactions: (
    owner: string,
    approvals: object,
    blockhash: string,
  ) => Uint8Array[];
  readonly readRevokes: (transaction: Uint8Array) => unknown;
  readonly PER_TRANSACTION: number;
};

export type OldDetect = {
  readonly ENDS: number;
  readonly readPermissions: (accounts: unknown, wallet: string) => unknown;
};

const load = createRequire(import.meta.url);
const APPS = path.resolve(import.meta.dirname, "../../..");

function hasEvery(value: unknown, names: readonly string[]): boolean {
  return isRecord(value) && names.every((name) => value[name] !== undefined);
}

function isOldFix(value: unknown): value is OldFix {
  const functions = ["decode", "encode", "isAddress", "revokeMessage", "revokeTransactions"];
  return hasEvery(value, [...functions, "readRevokes", "PER_TRANSACTION"]);
}

function isOldDetect(value: unknown): value is OldDetect {
  return hasEvery(value, ["ENDS", "readPermissions"]);
}

export function oldFix(): OldFix {
  const loaded: unknown = load(path.join(APPS, "site/checkup/fix.js"));
  if (!isOldFix(loaded)) throw new Error("the old fix.js has changed");
  return loaded;
}

export function oldDetect(): OldDetect {
  const loaded: unknown = load(path.join(APPS, "site/checkup/detect.js"));
  if (!isOldDetect(loaded)) throw new Error("the old detect.js has changed");
  return loaded;
}

export const FIXTURES = ["poisoned", "approvals", "handed-over"] as const;

export function fixture(name: (typeof FIXTURES)[number]) {
  const file = path.join(APPS, "checkup/fixtures", `${name}.json`);
  const read: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (!isRecord(read) || typeof read["wallet"] !== "string") throw new Error(`${name} changed`);
  return { ...read, wallet: read["wallet"] };
}

export function textsIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value !== "object" || value === null) return [];
  return Object.values(value).flatMap(textsIn);
}
