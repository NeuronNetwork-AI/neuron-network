import type { Bytes } from "../bytes.ts";
import { joinBytes } from "../bytes.ts";
import { PrivateQuestionError } from "../errors.ts";

const POINT_BYTES = 32;
const ONE_BYTE_LIMIT = 64;
const TWO_BYTES = 0x40;

function lengthFor(points: number): Bytes {
  const bytes = points * POINT_BYTES;
  return bytes < ONE_BYTE_LIMIT ? Uint8Array.of(bytes) : Uint8Array.of(TWO_BYTES | (bytes >> 8), bytes & 255);
}

export const writePoints = (points: readonly Uint8Array[]): Bytes => joinBytes(lengthFor(points.length), ...points);

export function readPoints(written: Bytes, count: number): { points: Bytes[]; rest: Bytes } {
  const length = lengthFor(count);
  const end = length.length + count * POINT_BYTES;
  const holdsThatMany = written.length >= end && length.every((byte, at) => written[at] === byte);
  if (!holdsThatMany) throw new PrivateQuestionError("not-tokens");
  const pointAt = (at: number): Bytes => written.slice(length.length + at * POINT_BYTES, length.length + (at + 1) * POINT_BYTES);
  return { points: Array.from({ length: count }, (_, at) => pointAt(at)), rest: written.slice(end) };
}
