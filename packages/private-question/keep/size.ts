import type { Bytes } from "../bytes.ts";
import { PrivateQuestionError } from "../errors.ts";

const SMALLEST = 16 * 1024;
const LARGEST = 32 * 1024 * 1024;
const LENGTH_BYTES = 4;

export function hideSize(content: Bytes): Bytes {
  let size = SMALLEST;
  while (size < content.length + LENGTH_BYTES) size *= 2;
  if (size > LARGEST) throw new PrivateQuestionError("too-long-to-keep");
  const padded = new Uint8Array(size);
  new DataView(padded.buffer).setUint32(0, content.length);
  padded.set(content, LENGTH_BYTES);
  return padded;
}

export function withoutPadding(padded: Bytes): Bytes {
  const length = new DataView(padded.buffer, padded.byteOffset).getUint32(0);
  return padded.slice(LENGTH_BYTES, LENGTH_BYTES + length);
}
