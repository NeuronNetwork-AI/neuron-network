import type { Bytes } from "./bytes.ts";
import { deriveKey } from "./cipher.ts";

const PIECE_BYTES = 256;
const ANSWER_LENGTHS = [40, 160, 640, 2560] as const;

const HEADER_BYTES = 2;
const LONGEST = 2560;

export const WORDS_PER_PIECE = PIECE_BYTES - HEADER_BYTES;

export type Piece = { readonly words: Bytes; readonly complete: boolean };

export const streamKeyOf = (answerKey: Bytes, nonce: Bytes): Promise<Bytes> => deriveKey(answerKey, nonce, "neuron-private-answer-v1 stream");

export function writePiece({ words, complete }: Piece): Bytes {
  const piece = new Uint8Array(PIECE_BYTES);
  piece.set([complete ? 1 : 0, words.length]);
  piece.set(words, HEADER_BYTES);
  return piece;
}

export function readPiece(piece: Bytes): Piece {
  const [complete = 0, length = 0] = piece;
  return { words: piece.slice(HEADER_BYTES, HEADER_BYTES + length), complete: complete === 1 };
}

export function streamLengthFor(pieces: number): number {
  return ANSWER_LENGTHS.find((length) => pieces <= length) ?? Math.ceil(pieces / LONGEST) * LONGEST;
}
