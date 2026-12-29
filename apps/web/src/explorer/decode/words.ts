import { UnreadableBytes } from "../bytes/reader.ts";
import type { ByteReader } from "../bytes/reader.ts";

export function pieces(reader: ByteReader, bytesEach: 2 | 4): number[] {
  if (reader.left % bytesEach !== 0) throw new UnreadableBytes("half a word piece");
  const read = () => (bytesEach === 2 ? reader.u16() : reader.u32());
  return Array.from({ length: reader.left / bytesEach }, read);
}
