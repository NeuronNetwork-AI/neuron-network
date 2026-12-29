import type { Bytes } from "./bytes.ts";
import { PrivateQuestionError } from "./errors.ts";

const KIB = 1024;
const LENGTH_BYTES = 4;

const LARGEST = 1024 * KIB;
export const QUESTION_SIZES = [16 * KIB, 64 * KIB, 256 * KIB, LARGEST] as const;

export const LONGEST_QUESTION = LARGEST - LENGTH_BYTES;

export function padQuestion(content: Bytes): Bytes {
  const size = QUESTION_SIZES.find((candidate) => content.length + LENGTH_BYTES <= candidate);
  if (size === undefined) throw new PrivateQuestionError("question-too-long");
  const padded = new Uint8Array(size);
  new DataView(padded.buffer).setUint32(0, content.length);
  padded.set(content, LENGTH_BYTES);
  return padded;
}

export function unpadQuestion(padded: Bytes): Bytes {
  if (!QUESTION_SIZES.some((size) => size === padded.length)) throw new PrivateQuestionError("damaged");
  const length = new DataView(padded.buffer, padded.byteOffset).getUint32(0);
  return padded.slice(LENGTH_BYTES, LENGTH_BYTES + length);
}
