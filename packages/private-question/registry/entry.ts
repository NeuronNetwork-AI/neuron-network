import type { Bytes } from "../bytes.ts";
import { toHex } from "../bytes.ts";

export type Entry = {
  readonly machine: string;
  readonly key: Bytes;
  readonly measurement: string;
  readonly from: number;
  readonly until: number;
  readonly provider: number;
  readonly dataCenter: number;
  readonly hasEnded: boolean;
  readonly models: readonly string[];
};

export const KIND = Uint8Array.of(84, 222, 61, 17, 101, 7, 186, 146);
export const DIGEST = { offset: 8, length: 32 } as const;

const KEY_AT = 72;
const MEASUREMENT_AT = 1_288;
const FROM_AT = 1_320;
const UNTIL_AT = 1_328;
const PROVIDER_AT = 1_336;
const DATA_CENTER_AT = 1_338;
const ENDED_AT = 1_340;
const MODEL_COUNT_AT = 1_341;
const MODELS_AT = 1_342;
const HASH_BYTES = 32;

export const digestIn = (account: Bytes): Bytes => account.slice(DIGEST.offset, DIGEST.offset + DIGEST.length);
export const coveredByDigest = (account: Bytes): Bytes => account.slice(DIGEST.offset + DIGEST.length);

export function readEntry(account: Bytes): Entry | null {
  const models = account[MODEL_COUNT_AT] ?? 0;
  if (account.length !== MODELS_AT + models * HASH_BYTES) return null;
  const view = new DataView(account.buffer, account.byteOffset);
  const hashAt = (at: number): string => toHex(account.subarray(at, at + HASH_BYTES));
  return {
    machine: hashAt(DIGEST.offset + DIGEST.length),
    key: account.slice(KEY_AT, MEASUREMENT_AT),
    measurement: hashAt(MEASUREMENT_AT),
    from: Number(view.getBigUint64(FROM_AT, true)),
    until: Number(view.getBigUint64(UNTIL_AT, true)),
    provider: view.getUint16(PROVIDER_AT, true),
    dataCenter: view.getUint16(DATA_CENTER_AT, true),
    hasEnded: account[ENDED_AT] !== 0,
    models: Array.from({ length: models }, (_, at) => hashAt(MODELS_AT + at * HASH_BYTES)),
  };
}
