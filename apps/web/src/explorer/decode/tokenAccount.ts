import { encodeBase58 } from "../../bytes/base58.ts";
import { ByteReader } from "../bytes/reader.ts";
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from "../programs/labels.ts";
import { NONE, numeric, pubkey } from "./value.ts";
import type { Field } from "./value.ts";

const MINT_LENGTH = 82;
const ACCOUNT_LENGTH = 165;

export type TokenAccount =
  | { readonly kind: "Token mint"; readonly decimals: number; readonly fields: readonly Field[] }
  | { readonly kind: "Token account"; readonly mint: string; readonly fields: readonly Field[] };

export function mintDecimalsOf(data: Uint8Array): number | undefined {
  return data.length === MINT_LENGTH ? data[44] : undefined;
}

function mint(data: Uint8Array): TokenAccount {
  const reader = new ByteReader(data);
  const hasAuthority = reader.u32();
  const authority = reader.bytes(32);
  const [supply, decimals] = [reader.u64(), reader.u8()];
  const fields: Field[] = [
    { name: "mint_authority", value: hasAuthority ? pubkey(encodeBase58(authority)) : NONE },
    { name: "supply", value: numeric(supply) },
    { name: "decimals", value: numeric(decimals) },
  ];
  return { kind: "Token mint", decimals, fields };
}

function holding(data: Uint8Array): TokenAccount {
  const reader = new ByteReader(data);
  const [mintAddress, owner] = [encodeBase58(reader.bytes(32)), encodeBase58(reader.bytes(32))];
  const fields: Field[] = [
    { name: "mint", value: pubkey(mintAddress) },
    { name: "owner", value: pubkey(owner) },
    { name: "amount", value: numeric(reader.u64()) },
  ];
  return { kind: "Token account", mint: mintAddress, fields };
}

export function decodeTokenAccount(owner: string, data: Uint8Array): TokenAccount | null {
  if (owner !== TOKEN_PROGRAM && owner !== TOKEN_2022_PROGRAM) return null;
  if (data.length === MINT_LENGTH) return mint(data);
  return data.length >= ACCOUNT_LENGTH ? holding(data) : null;
}
