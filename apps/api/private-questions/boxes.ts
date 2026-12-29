import type { AnswerBox } from "./answer-box.ts";
import type { Told } from "./schemas.ts";

const HOUR_MS = 3_600_000;

export class Boxes {
  readonly #byKey = new Map<string, AnswerBox>();
  readonly #byQuestion = new Map<string, AnswerBox>();
  readonly #mostBytes: number;
  #bytes = 0;

  constructor(mostBytes: number) {
    this.#mostBytes = mostBytes;
  }

  get isFull(): boolean {
    return this.#bytes >= this.#mostBytes;
  }

  open(box: AnswerBox): void {
    this.#byKey.set(box.key, box);
    this.#byQuestion.set(box.question, box);
  }

  withKey(key: string): AnswerBox | undefined {
    return this.#byKey.get(key);
  }

  about(question: string): AnswerBox | undefined {
    return this.#byQuestion.get(question);
  }

  tell(question: string, told: Told): void {
    this.#bytes += this.about(question)?.add(told) ?? 0;
  }

  end(question: string, told: Told, now: number): void {
    this.tell(question, told);
    this.about(question)?.end(now);
  }

  forget(box: AnswerBox): void {
    this.#byKey.delete(box.key);
    if (this.#byQuestion.delete(box.question)) this.#bytes -= box.bytes;
  }

  outOfTime(now: number): AnswerBox[] {
    return [...this.#byQuestion.values()].filter(({ endedAt, readAt }) => now - (endedAt ?? readAt) > HOUR_MS);
  }

  makeRoom(): void {
    for (const box of this.#byQuestion.values()) {
      if (!this.isFull) return;
      if (box.endedAt !== null) this.forget(box);
    }
  }
}
