import { expect, test } from "vite-plus/test";
import { ByteReader, UnreadableBytes } from "../bytes/reader.ts";
import { parseType } from "../programs/idlType.ts";
import type { TypeShape } from "../programs/parseProgramIdl.ts";
import { bytes, u32, u64, u8 } from "../testing/bytes.ts";
import { decodeValue } from "./borsh.ts";

const types = new Map<string, TypeShape>([
  ["Kind", { kind: "enum", variants: [{ name: "Paid", fields: "unit" }] }],
]);
const decode = (type: unknown, data: Uint8Array) =>
  decodeValue(new ByteReader(data), parseType(type), types);

test.each([
  ["i8", bytes(u8(255)), -1],
  ["i64", bytes(u64(18_446_744_073_709_551_615n)), -1n],
  ["u128", bytes(u64(1), u64(1)), 18_446_744_073_709_551_617n],
])("reads an %s", (type, data, value) => {
  expect(decode(type, data)).toEqual({ kind: "number", value });
});

test("reads an enum by its index and an unknown one as a question mark", () => {
  expect(decode({ defined: { name: "Kind" } }, bytes(u8(0)))).toEqual({
    kind: "text",
    text: "Paid",
  });
  expect(decode({ defined: { name: "Kind" } }, bytes(u8(4)))).toEqual({ kind: "text", text: "?" });
});

test.each([
  ["a list claiming more items than it has bytes", { vec: "u64" }, bytes(u32(4_000_000_000))],
  ["a type it does not know", "f32", bytes(u32(1))],
  ["a definition that is missing", { defined: "Nope" }, bytes(u8(1))],
])("cannot read %s", (_, type, data) => {
  expect(() => decode(type, data)).toThrow(UnreadableBytes);
});
