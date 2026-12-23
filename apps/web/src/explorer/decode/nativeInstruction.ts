import { ByteReader, readOrNull } from "../bytes/reader.ts";
import { viewOf } from "../bytes/encodings.ts";
import { numeric } from "./value.ts";
import type { Field } from "./value.ts";
import { undecoded } from "./instructionShape.ts";
import type { Decoded } from "./instructionShape.ts";

const SYSTEM = new Map([
  [0, "createAccount"],
  [1, "assign"],
  [2, "transfer"],
  [3, "createAccountWithSeed"],
  [8, "allocate"],
]);
const TOKEN = new Map([
  [0, "initializeMint"],
  [1, "initializeAccount"],
  [3, "transfer"],
  [4, "approve"],
  [5, "revoke"],
  [6, "setAuthority"],
  [7, "mintTo"],
  [8, "burn"],
  [9, "closeAccount"],
  [12, "transferChecked"],
  [14, "mintToChecked"],
  [17, "syncNative"],
  [18, "initializeAccount3"],
  [20, "initializeMint2"],
  [21, "getAccountDataSize"],
  [22, "initializeImmutableOwner"],
]);
const MOVES_TOKENS = [3, 7, 8, 12, 14];

function wide(data: Uint8Array, from: number, names: readonly string[]): readonly Field[] {
  const fields = readOrNull(() => {
    const reader = new ByteReader(data).skip(from);
    return names.map((name) => ({ name, value: numeric(reader.u64()) }));
  });
  return fields ?? [];
}

export function decodeSystem(data: Uint8Array, keys: readonly string[]): Decoded {
  if (data.length < 4) return undecoded(keys);
  const tag = viewOf(data).getUint32(0, true);
  const name = SYSTEM.get(tag) ?? `instruction ${tag}`;
  const base = { ...undecoded(keys), name };
  if (tag === 2) return { ...base, args: wide(data, 4, ["lamports"]) };
  return tag === 0 ? { ...base, args: wide(data, 4, ["lamports", "space"]) } : base;
}

export function decodeToken(data: Uint8Array, keys: readonly string[]): Decoded {
  const tag = data[0];
  if (tag === undefined) return undecoded(keys);
  const base = { ...undecoded(keys), name: TOKEN.get(tag) ?? `instruction ${tag}` };
  return MOVES_TOKENS.includes(tag) ? { ...base, args: wide(data, 1, ["amount"]) } : base;
}

export function decodeAssociatedToken(data: Uint8Array, keys: readonly string[]): Decoded {
  const tag = data[0] ?? 0;
  const other = tag === 1 ? "createIdempotent" : "recoverNested";
  return { ...undecoded(keys), name: tag === 0 ? "create" : other };
}

function limit(data: Uint8Array, name: string, read: (reader: ByteReader) => Field): Field[] {
  const field = readOrNull(() => read(new ByteReader(data).skip(1)));
  return field ? [field] : [];
}

export function decodeComputeBudget(data: Uint8Array, keys: readonly string[]): Decoded {
  const [tag, base] = [data[0], undecoded(keys)];
  if (tag === undefined) return base;
  if (tag === 2) {
    const args = limit(data, "units", (r) => ({ name: "units", value: numeric(r.u32()) }));
    return { ...base, name: "setComputeUnitLimit", args };
  }
  if (tag !== 3) return { ...base, name: `instruction ${tag}` };
  const price = (r: ByteReader) => ({ name: "microLamports", value: numeric(r.u64()) });
  return { ...base, name: "setComputeUnitPrice", args: limit(data, "microLamports", price) };
}
