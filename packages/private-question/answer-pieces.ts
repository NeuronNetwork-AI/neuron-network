import type { Bytes } from "./bytes.ts";
import { deriveKey } from "./cipher.ts";
import { PrivateQuestionError } from "./errors.ts";

const PIECE_BYTES = 256;
const ANSWER_LENGTHS = [40, 160, 640, 2560] as const;
const KINDS = ["words", "stopped", "finished", "longest"] as const;

const HEADER_BYTES = 2;
const WORK_BYTES = 32;
const LONGEST = 2560;

export const WORDS_PER_PIECE = PIECE_BYTES - HEADER_BYTES;

export type Ending = Exclude<(typeof KINDS)[number], "words">;
export type Closing = { readonly ending: Ending; readonly work: Bytes };
export type Piece = { readonly words: Bytes } | { readonly closing: Closing };

export const streamKeyOf = (answerKey: Bytes, nonce: Bytes): Promise<Bytes> => deriveKey(answerKey, nonce, "neuron-private-answer-v1 stream");

function laidOut(kind: (typeof KINDS)[number], content: Bytes): Bytes {
  const piece = new Uint8Array(PIECE_BYTES);
  piece.set([KINDS.indexOf(kind), content.length]);
  piece.set(content, HEADER_BYTES);
  return piece;
}

export const writePiece = (piece: Piece): Bytes => ("words" in piece ? laidOut("words", piece.words) : laidOut(piece.closing.ending, piece.closing.work));

export function readPiece(piece: Bytes): Piece {
  const [kindNumber = 0, length = 0] = piece;
  const kind = KINDS[kindNumber];
  const content = piece.slice(HEADER_BYTES, HEADER_BYTES + length);
  if (kind === "words") return { words: content };
  if (kind === undefined || length !== WORK_BYTES) throw new PrivateQuestionError("damaged");
  return { closing: { ending: kind, work: content } };
}

export function streamLengthFor(pieces: number): number {
  return ANSWER_LENGTHS.find((length) => pieces <= length) ?? Math.ceil(pieces / LONGEST) * LONGEST;
}
