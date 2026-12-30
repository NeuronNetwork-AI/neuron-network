export const HEADER_LEN = 136;

export type PageBody = { firstEntry: number; lastEntry: number; recordHead: Buffer; firstTurn: number; lastTurn: number; lines: number; chainSlot: number; fromTs: number; toTs: number; textLen: number };
export type PageHeader = PageBody & { index: number; prevRecordHead: Buffer };

export const u32 = (value: number): Buffer => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(Number(value));
  return bytes;
};
export const u64 = (value: number | bigint): Buffer => {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64LE(BigInt(value));
  return bytes;
};
const i64 = (value: number | bigint): Buffer => {
  const bytes = Buffer.alloc(8);
  bytes.writeBigInt64LE(BigInt(value));
  return bytes;
};

export function headerBytes(header: PageHeader): Buffer {
  const { index, firstEntry, lastEntry, prevRecordHead, recordHead, firstTurn, lastTurn, lines, chainSlot, fromTs, toTs, textLen } = header;
  const bytes = Buffer.concat([u64(index), u64(firstEntry), u64(lastEntry), prevRecordHead, recordHead, u64(firstTurn), u64(lastTurn), u32(lines), u64(chainSlot), i64(fromTs), i64(toTs), u32(textLen)]);
  if (bytes.length !== HEADER_LEN) throw new Error(`a page header is ${HEADER_LEN} bytes, got ${bytes.length}`);
  return bytes;
}

export function parseHeader(bytes: Buffer, at = 0): PageHeader {
  const number = (offset: number): number => Number(bytes.readBigUInt64LE(at + offset));
  return {
    index: number(0),
    firstEntry: number(8),
    lastEntry: number(16),
    prevRecordHead: Buffer.from(bytes.subarray(at + 24, at + 56)),
    recordHead: Buffer.from(bytes.subarray(at + 56, at + 88)),
    firstTurn: number(88),
    lastTurn: number(96),
    lines: bytes.readUInt32LE(at + 104),
    chainSlot: number(108),
    fromTs: Number(bytes.readBigInt64LE(at + 116)),
    toTs: Number(bytes.readBigInt64LE(at + 124)),
    textLen: bytes.readUInt32LE(at + 132),
  };
}
