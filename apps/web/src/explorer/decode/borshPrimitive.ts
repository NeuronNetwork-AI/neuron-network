import { encodeBase58 } from "../../bytes/base58.ts";
import { UnreadableBytes } from "../bytes/reader.ts";
import type { ByteReader } from "../bytes/reader.ts";
import { numeric, pubkey, text } from "./value.ts";
import type { Value } from "./value.ts";

type Decoder = (reader: ByteReader) => Value;

const PRIMITIVES: ReadonlyMap<string, Decoder> = new Map(
  Object.entries<Decoder>({
    bool: (reader) => ({ kind: "flag", value: reader.u8() !== 0 }),
    u8: (reader) => numeric(reader.u8()),
    i8: (reader) => numeric((reader.u8() << 24) >> 24),
    u16: (reader) => numeric(reader.u16()),
    u32: (reader) => numeric(reader.u32()),
    i32: (reader) => numeric(reader.i32()),
    u64: (reader) => numeric(reader.u64()),
    i64: (reader) => numeric(reader.i64()),
    u128: (reader) => {
      const [low, high] = [reader.u64(), reader.u64()];
      return numeric((high << 64n) | low);
    },
    pubkey: (reader) => pubkey(encodeBase58(reader.bytes(32))),
    string: (reader) => text(new TextDecoder().decode(reader.bytes(reader.u32()))),
    bytes: (reader) => ({ kind: "bytes", bytes: reader.bytes(reader.u32()) }),
  }),
);

export function decodePrimitive(reader: ByteReader, name: string): Value {
  const decode = PRIMITIVES.get(name);
  if (!decode) throw new UnreadableBytes(`type ${name}`);
  return decode(reader);
}
