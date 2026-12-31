import { expect, test } from "vite-plus/test";
import { decodeBase58, encodeBase58 } from "../../bytes/base58.ts";
import { fromBase64, toHex } from "./encodings.ts";
import { ByteReader, readOrNull, UnreadableBytes } from "./reader.ts";

test("base58 keeps leading zero bytes as ones", () => {
  expect(decodeBase58("11z")).toEqual(Uint8Array.of(0, 0, 57));
  expect(encodeBase58(Uint8Array.of(0, 0, 57))).toBe("11z");
});

test("base58 carries into a second byte", () => {
  expect(decodeBase58("5R")).toEqual(Uint8Array.of(1, 0));
  expect(encodeBase58(Uint8Array.of(1, 0))).toBe("5R");
});

test.each(["0", "O", "I", "l", "a b"])("base58 refuses %j", (text) => {
  expect(decodeBase58(text)).toBeNull();
});

test("base58 refuses text far longer than any transaction", () => {
  expect(decodeBase58("2".repeat(40_000))).toBeNull();
});

test("hex writes two digits for every byte", () => {
  expect(toHex(Uint8Array.of(0, 15, 255))).toBe("000fff");
});

test("base64 that is not base64 reads as nothing", () => {
  expect(fromBase64("***")).toBeNull();
});

test("a 64-bit number keeps every digit", () => {
  const reader = new ByteReader(Uint8Array.of(1, 0, 0, 0, 0, 0, 0x20, 0));

  expect(reader.u64()).toBe(9_007_199_254_740_993n);
});

test("reading past the end is unreadable", () => {
  const reader = new ByteReader(Uint8Array.of(1, 2, 3));

  expect(() => reader.u32()).toThrow(UnreadableBytes);
  expect(readOrNull(() => reader.u32())).toBeNull();
});
