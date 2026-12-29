import { readPiece, streamKeyOf } from "./answer-pieces.ts";
import type { Bytes } from "./bytes.ts";
import { openBytes } from "./cipher.ts";

export class AnswerReader {
  readonly #key: Bytes;
  readonly #decoder = new TextDecoder();
  #read = 0;
  #complete = false;

  private constructor(key: Bytes) {
    this.#key = key;
  }

  static async open(answerKey: Bytes, nonce: Bytes): Promise<AnswerReader> {
    return new AnswerReader(await streamKeyOf(answerKey, nonce));
  }

  get complete(): boolean {
    return this.#complete;
  }

  async read(sealed: Bytes): Promise<string> {
    const { words, complete } = readPiece(await openBytes(this.#key, this.#read, sealed));
    this.#read += 1;
    this.#complete = complete;
    return this.#decoder.decode(words, { stream: !complete });
  }
}
