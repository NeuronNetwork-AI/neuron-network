import type { AnswerReader } from "../answer-reader.ts";
import type { Bytes } from "../bytes.ts";
import { randomBytes, sameBytes } from "../bytes.ts";
import type { AnswerKeys } from "../device.ts";
import { lockQuestion, readerFor } from "../device.ts";
import type { ApprovedMachine } from "../group.ts";
import { LARGEST_GROUP } from "../group.ts";
import type { LockedQuestion } from "../locked-question.ts";
import type { Signed, SignRequest } from "../pair/sign.ts";
import { fingerprintsOf, isSignedBy, leafOf, pairOf, statementOf } from "../receipt/index.ts";
import type { Statement } from "../receipt/index.ts";
import { shuffled } from "../shuffled.ts";
import type { KnownQuestion } from "./known-question.ts";

const SALT_BYTES = 32;

export type Failure = KnownQuestion & SignRequest & { readonly machine: string; readonly signed: Signed };
export type Verdict = { readonly passed: true } | { readonly passed: false; readonly proof: Failure | null };

type Parts = { readonly machine: string; readonly known: KnownQuestion; readonly sent: Bytes; readonly answerKeys: AnswerKeys; readonly locked: LockedQuestion };

const FAILED: Verdict = { passed: false, proof: null };

function isSame(one: Statement, other: Statement): boolean {
  return sameBytes(one.question, other.question) && sameBytes(one.answer, other.answer) && sameBytes(one.rest, other.rest);
}

export class Trial {
  readonly locked: LockedQuestion;
  readonly #parts: Parts;
  #reader: AnswerReader | null = null;
  #read = 0;
  #isRight = true;

  private constructor(parts: Parts) {
    this.#parts = parts;
    this.locked = parts.locked;
  }

  static async of(machine: ApprovedMachine, { question, answer }: KnownQuestion, approved: readonly ApprovedMachine[]): Promise<Trial> {
    const others = shuffled(approved.filter(({ id }) => id !== machine.id)).slice(0, LARGEST_GROUP - 1);
    const fresh = { ...question, salt: randomBytes(SALT_BYTES) };
    const locked = await lockQuestion(fresh, [machine, ...others]);
    return new Trial({ machine: machine.id, known: { question: fresh, answer }, ...locked });
  }

  async started(nonce: Bytes): Promise<void> {
    const { machine, answerKeys } = this.#parts;
    if (answerKeys.has(machine)) this.#reader = await readerFor(answerKeys, { machine, nonce });
  }

  async read(sealed: Bytes): Promise<void> {
    this.#isRight &&= await this.#isExpected(sealed).catch(() => false);
  }

  signRequest(at: number): SignRequest {
    const { machine, locked } = this.#parts;
    const [partner = machine] = shuffled(locked.openings.map((opening) => opening.machine).filter((id) => id !== machine));
    return { machines: pairOf(machine, partner), at };
  }

  async judge(signed: Signed, request: SignRequest): Promise<Verdict> {
    const { machine, known, sent } = this.#parts;
    const isGenuine = isSignedBy(machine, await leafOf(signed.statement), signed.signature);
    if (!isGenuine) return FAILED;
    const right = await statementOf({ ...(await fingerprintsOf({ question: known.question, sent }, known.answer)), model: known.question.model, ...request });
    if (isSame(signed.statement, right)) return this.#hasReadAll() ? { passed: true } : FAILED;
    const isAboutThis = sameBytes(signed.statement.question, right.question);
    return isAboutThis ? { passed: false, proof: { ...known, ...request, machine, signed } } : FAILED;
  }

  #hasReadAll(): boolean {
    return this.#isRight && this.#reader !== null && this.#reader.closing !== null;
  }

  async #isExpected(sealed: Bytes): Promise<boolean> {
    if (this.#reader === null) return false;
    const { answer } = this.#parts.known;
    const words = await this.#reader.read(sealed);
    const expected = answer.words.subarray(this.#read, this.#read + words.length);
    this.#read += words.length;
    const { closing } = this.#reader;
    if (closing === null) return sameBytes(words, expected);
    const endsAlike = closing.ending === answer.ending && sameBytes(closing.work, answer.work);
    return endsAlike && this.#read === answer.words.length;
  }
}
