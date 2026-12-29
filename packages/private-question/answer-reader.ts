import type { Closing } from "./answer-pieces.ts";
import { readPiece, streamKeyOf } from "./answer-pieces.ts";
import type { Bytes } from "./bytes.ts";
import { openBytes } from "./cipher.ts";
import { PrivateQuestionError } from "./errors.ts";

const NO_WORDS = new Uint8Array(0);

export class AnswerReader {
  readonly #key: Bytes;
  #read = 0;
  #closing: Closing | null = null;
  #before: Promise<unknown> = Promise.resolve();

  private constructor(key: Bytes) {
    this.#key = key;
  }

  static async open(answerKey: Bytes, nonce: Bytes): Promise<AnswerReader> {
    return new AnswerReader(await streamKeyOf(answerKey, nonce));
  }

  get closing(): Closing | null {
    return this.#closing;
  }

  read(sealed: Bytes): Promise<Bytes> {
    const reading = this.#before.then(() => this.#readNext(sealed));
    this.#before = reading.catch(() => undefined);
    return reading;
  }

  async #readNext(sealed: Bytes): Promise<Bytes> {
    const piece = readPiece(await openBytes(this.#key, this.#read, sealed));
    this.#read += 1;
    const isFiller = "words" in piece && piece.words.length === 0;
    if (this.#closing !== null && !isFiller) throw new PrivateQuestionError("damaged");
    if ("words" in piece) return piece.words;
    this.#closing = piece.closing;
    return NO_WORDS;
  }
}
