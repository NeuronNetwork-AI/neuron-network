import { createHash } from "node:crypto";
import type { Bytes } from "../bytes.ts";
import { joinBytes, toBase64 } from "../bytes.ts";
import type { Rules, Service } from "../registry/index.ts";

export const NOW = 1_800_000_000;
export const MODEL = "ab".repeat(32);
const SOFTWARE = "cd".repeat(32);
export const RULES: Rules = { measurements: new Set([SOFTWARE]), models: new Set([MODEL]), dataCenters: new Map([[3, new Set([700])]]) };

type Made = { machine: number | string; key?: Bytes; measurement?: string; from?: number; until?: number; provider?: number; dataCenter?: number; ended?: number; models?: readonly string[] };

const hex = (text: string) => Buffer.from(text, "hex");
const littleEndian = (value: number, bytes: number) => Buffer.from(Array.from({ length: bytes }, (_, at) => Math.floor(value / 256 ** at) % 256));
const thirtyTwo = (value: number) => Buffer.concat([littleEndian(value, 4), Buffer.alloc(28, 9)]);

export const nameOf = (machine: number): string => thirtyTwo(machine).toString("hex");

export function anAccount({ machine, key = new Uint8Array(1_216).fill(7), measurement = SOFTWARE, from = NOW - 100, until = NOW + 100, provider = 3, dataCenter = 700, ended = 0, models = [MODEL] }: Made): Bytes {
  const place = [littleEndian(provider, 2), littleEndian(dataCenter, 2)];
  const body = Buffer.concat([typeof machine === "string" ? hex(machine) : thirtyTwo(machine), key, hex(measurement), littleEndian(from, 8), littleEndian(until, 8), ...place, Buffer.of(ended, models.length), ...models.map(hex)]);
  return joinBytes(createHash("sha256").update("account:SealedMachine").digest().subarray(0, 8), createHash("sha256").update(body).digest(), body);
}

export const resealed = (account: Bytes): Bytes => joinBytes(account.slice(0, 8), createHash("sha256").update(account.slice(40)).digest(), account.slice(40));

export function aTokenKey(key: Bytes, { from = NOW - 100, until = NOW + 100, ended = 0 } = {}): Bytes {
  const kind = createHash("sha256").update("account:TokenKey").digest().subarray(0, 8);
  return joinBytes(kind, key, littleEndian(from, 8), littleEndian(until, 8), Uint8Array.of(ended));
}

export type Accounts = Map<string, Bytes>;
export const accountsFor = (count: number): Accounts => new Map(Array.from({ length: count }, (_, at) => [`address-${at}`, anAccount({ machine: at })]));

type Slice = { offset: number; length: number };
const shown = (account: Bytes, slice?: Slice) => ({ data: [toBase64(slice ? account.slice(slice.offset, slice.offset + slice.length) : account), "base64"], owner: "program", lamports: 1 });

export class StandInService implements Service {
  readonly name: string;
  readonly asked: { method: string; params: readonly unknown[] }[] = [];
  listed: Accounts;
  given: Accounts;

  constructor(name: string, accounts: Accounts) {
    [this.name, this.listed, this.given] = [name, accounts, accounts];
  }

  readonly ask = async (method: string, params: readonly unknown[]): Promise<unknown> => {
    this.asked.push({ method, params });
    if (method === "getMultipleAccounts") return { value: (params[0] as string[]).map((address) => (this.given.has(address) ? shown(this.given.get(address) as Bytes) : null)) };
    const { dataSlice, filters } = params[1] as { dataSlice?: Slice; filters: { memcmp: { bytes: string } }[] };
    const ofThatKind = [...this.listed].filter(([, account]) => toBase64(account.slice(0, 8)) === filters[0]?.memcmp.bytes);
    return ofThatKind.map(([pubkey, account]) => ({ pubkey, account: shown(account, dataSlice) }));
  };
}

export const failing = (name: string): Service => ({ name, ask: () => Promise.reject(new Error("down")) });
