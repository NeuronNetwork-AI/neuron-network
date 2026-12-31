import type { Closing, Piece } from "./answer-pieces.ts";
import { WORDS_PER_PIECE, streamKeyOf, streamLengthFor, writePiece } from "./answer-pieces.ts";
import type { Bytes } from "./bytes.ts";
import { joinBytes, randomBytes } from "./bytes.ts";
import { sealBytes } from "./cipher.ts";

export class AnswerStream {
  readonly nonce: Bytes;
  readonly #key: Bytes;
  #waiting: Bytes = new Uint8Array(0);
  #closing: Closing | null = null;
  #sent = 0;
  #length = Infinity;

  private constructor(key: Bytes, nonce: Bytes) {
    this.#key = key;
    this.nonce = nonce;
  }

  static async open(answerKey: Bytes): Promise<AnswerStream> {
    const nonce = randomBytes(32);
    return new AnswerStream(await streamKeyOf(answerKey, nonce), nonce);
  }

  write(words: Uint8Array): void {
    if (this.#closing !== null) throw new Error("This answer is already finished.");
    this.#waiting = joinBytes(this.#waiting, words);
  }

  finish(closing: Closing): void {
    this.#closing = closing;
  }

  async next(): Promise<Bytes | null> {
    if (this.#sent >= this.#length) return null;
    const piece = this.#nextPiece();
    const count = this.#sent++;
    if ("closing" in piece) this.#length = streamLengthFor(this.#sent);
    return sealBytes(this.#key, count, writePiece(piece));
  }

  #nextPiece(): Piece {
    const isDue = this.#waiting.length === 0 && this.#length === Infinity;
    if (isDue && this.#closing !== null) return { closing: this.#closing };
    const words = this.#waiting.slice(0, WORDS_PER_PIECE);
    this.#waiting = this.#waiting.slice(WORDS_PER_PIECE);
    return { words };
  }
}
