import { decodeBase58, encodeBase58 } from "../bytes/base58.ts";
import { isAddress as looksLikeAddress } from "../wallet/address.ts";

const ADDRESS_BYTES = 32;

export const encode = encodeBase58;

export function decode(text: string): Uint8Array {
  const bytes = decodeBase58(text);
  if (!bytes) throw new Error("not base58");
  return bytes;
}

export function isAddress(text: string): boolean {
  return looksLikeAddress(text) && decode(text).length === ADDRESS_BYTES;
}
