import { readPiece, streamKeyOf } from "./answer-pieces.ts";
import type { Bytes } from "./bytes.ts";
import { openBytes } from "./cipher.ts";

export type Words = { readonly bytes: Bytes; readonly text: string };

export class AnswerReader {
  readonly #key: Bytes;
  readonly #decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  #read = 0;
  #complete = false;
  #before: Promise<unknown> = Promise.resolve();

  private constructor(key: Bytes) {
    this.#key = key;
  }

  static async open(answerKey: Bytes, nonce: Bytes): Promise<AnswerReader> {
    return new AnswerReader(await streamKeyOf(answerKey, nonce));
  }

  get complete(): boolean {
    return this.#complete;
  }

  read(sealed: Bytes): Promise<Words> {
    const reading = this.#before.then(() => this.#readNext(sealed));
    this.#before = reading.catch(() => undefined);
    return reading;
  }

  async #readNext(sealed: Bytes): Promise<Words> {
    const { words, complete } = readPiece(await openBytes(this.#key, this.#read, sealed));
    this.#read += 1;
    this.#complete = complete;
    return { bytes: words, text: this.#decoder.decode(words, { stream: !complete }) };
  }
}
