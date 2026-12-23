const HEADER_BYTES = 96;
const ADDRESS_BYTES = 32;
const MOST_PARTS = 64;
const CONFIG_BYTES = 64;
const OWNER_BYTES = 32;
const NUMBER_BYTES = 4;
const WORD_BYTES = 2;
const PARTS_AT = 12;
const WIDTH_AT = 4;
const WORDS_AT = 16;

export const LONGEST_HEAD_BYTES = HEADER_BYTES + ADDRESS_BYTES * (MOST_PARTS - 1) + CONFIG_BYTES;
export const OWNER = { offset: 0, length: OWNER_BYTES };

const upToEight = (bytes: number): number => (bytes + 7) & ~7;

export function modelWidth(modelHead: Buffer): number {
  const parts = Math.max(1, modelHead.readUInt32LE(PARTS_AT));
  return modelHead.readUInt32LE(HEADER_BYTES + ADDRESS_BYTES * (parts - 1) + WIDTH_AT);
}

export function wordsSoFar(sessionHead: Buffer, width: number): { offset: number; length: number } {
  const words = sessionHead.readUInt32LE(OWNER_BYTES + WORDS_AT);
  return { offset: OWNER_BYTES + upToEight(HEADER_BYTES + width * NUMBER_BYTES), length: words * WORD_BYTES };
}
