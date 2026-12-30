import { encodeBase58 } from "../../bytes/base58.ts";

const little = (width: number, value: bigint) =>
  Array.from({ length: width }, (_, i) => Number((value >> BigInt(8 * i)) & 0xffn));

export const u8 = (value: number) => little(1, BigInt(value));
export const u16 = (value: number) => little(2, BigInt(value));
export const u32 = (value: number) => little(4, BigInt(value));
export const u64 = (value: number | bigint) => little(8, BigInt(value));
export const ascii = (text: string) => Array.from(text, (char) => char.charCodeAt(0));
export const filled = (length: number, byte: number) => Array<number>(length).fill(byte);
export const key = (byte: number) => filled(32, byte);

export function bytes(...parts: readonly (readonly number[])[]): Uint8Array {
  return Uint8Array.from(parts.flat());
}

export const address = (byte: number) => encodeBase58(Uint8Array.from(key(byte)));
export const base58 = encodeBase58;
export const base64 = (data: Uint8Array) => btoa(String.fromCharCode(...data));
