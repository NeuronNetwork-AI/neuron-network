import type { Closing } from "../answer-pieces.ts";
import type { AnswerReader } from "../answer-reader.ts";
import type { AnswerKeys, AnswerStart } from "../device.ts";
import { readerFor } from "../device.ts";
import type { Bytes } from "../bytes.ts";
import { sameBytes } from "../bytes.ts";
import { PrivateQuestionError } from "../errors.ts";
import { GrowingBytes } from "../growing-bytes.ts";
import type { WholeAnswer } from "../receipt/index.ts";

type Side = { readonly machine: string; readonly reader: Promise<AnswerReader>; readonly words: GrowingBytes; closing: Closing | null };

export type Agreement = "writing" | "agreed" | "disagreed";

function sameStart(one: Uint8Array, other: Uint8Array): number {
  const shorter = Math.min(one.length, other.length);
  let same = 0;
  while (same < shorter && one[same] === other[same]) same += 1;
  return same;
}

const openSide = (answerKeys: AnswerKeys, start: AnswerStart): Side => ({ machine: start.machine, reader: readerFor(answerKeys, start), words: new GrowingBytes(), closing: null });

export class AgreedAnswer {
  readonly #answerKeys: AnswerKeys;
  readonly #agreed = new GrowingBytes();
  readonly #decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  #sides: readonly [Side, Side];
  #differs = false;

  constructor(answerKeys: AnswerKeys, [first, second]: readonly [AnswerStart, AnswerStart]) {
    if (first.machine === second.machine) throw new PrivateQuestionError("same-machine-twice");
    this.#answerKeys = answerKeys;
    this.#sides = [openSide(answerKeys, first), openSide(answerKeys, second)];
  }

  get machines(): readonly [string, string] {
    return [this.#sides[0].machine, this.#sides[1].machine];
  }

  get agreement(): Agreement {
    if (this.#differs) return "disagreed";
    return this.#sides.every(({ closing }) => closing !== null) ? "agreed" : "writing";
  }

  get whole(): WholeAnswer | null {
    const [one, other] = this.#sides.map(({ closing }) => closing);
    if (this.#differs || !one || !other) return null;
    return { words: this.#agreed.copy(), ...one };
  }

  async read(machine: string, sealed: Bytes): Promise<string> {
    const side = this.#sideOf(machine);
    const reader = await side.reader;
    const words = await reader.read(sealed);
    if (!this.#sides.includes(side)) return "";
    side.closing = reader.closing;
    const from = side.words.length;
    side.words.append(words);
    this.#differs ||= !this.#fitsWhatIsAgreed(side, from);
    return this.#differs ? "" : this.#agreeOnMore();
  }

  replace(machine: string, start: AnswerStart): void {
    if (this.machines.includes(start.machine)) throw new PrivateQuestionError("same-machine-twice");
    this.#sideOf(machine);
    const fresh = openSide(this.#answerKeys, start);
    const [first, second] = this.#sides;
    this.#sides = first.machine === machine ? [fresh, second] : [first, fresh];
  }

  #sideOf(machine: string): Side {
    const side = this.#sides.find((candidate) => candidate.machine === machine);
    if (side === undefined) throw new PrivateQuestionError("outside-the-pair");
    return side;
  }

  #fitsWhatIsAgreed({ words }: Side, from: number): boolean {
    const written = words.between(from, this.#agreed.length);
    return sameStart(written, this.#agreed.between(from, words.length)) === written.length;
  }

  #agreeOnMore(): string {
    const [one, other] = this.#sides.map(({ words }) => words.between(this.#agreed.length, words.length));
    if (one === undefined || other === undefined) return "";
    const same = sameStart(one, other);
    const text = this.#decoder.decode(one.subarray(0, same), { stream: true });
    this.#agreed.append(one.subarray(0, same));
    this.#differs = same < Math.min(one.length, other.length) || this.#endedApart();
    return text;
  }

  #endedApart(): boolean {
    const [one, other] = this.#sides;
    const wroteOn = (ended: Side, still: Side) => ended.closing !== null && still.words.length > ended.words.length;
    if (wroteOn(one, other) || wroteOn(other, one)) return true;
    const [oneEnd, otherEnd] = [one.closing, other.closing];
    if (oneEnd === null || otherEnd === null) return false;
    const endedAlike = oneEnd.ending === otherEnd.ending && sameBytes(oneEnd.work, otherEnd.work);
    return one.words.length !== other.words.length || !endedAlike;
  }
}
