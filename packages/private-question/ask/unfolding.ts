import type { Bytes } from "../bytes.ts";
import type { AnswerKeys, AnswerStart } from "../device.ts";
import { PrivateQuestionError } from "../errors.ts";
import { AgreedAnswer } from "../pair/agreed-answer.ts";

type Early = { readonly machine: string; readonly piece: Bytes };

export class Unfolding {
  readonly #answerKeys: AnswerKeys;
  #answer: AgreedAnswer | null = null;
  #starts: AnswerStart[] = [];
  #early: Early[] = [];
  #toReplace: string[] = [];

  constructor(answerKeys: AnswerKeys) {
    this.#answerKeys = answerKeys;
  }

  get answer(): AgreedAnswer | null {
    return this.#answer;
  }

  async started(start: AnswerStart): Promise<string> {
    if (this.#answer !== null) return this.#takeOver(this.#answer, start);
    this.#starts.push(start);
    const [one, other] = this.#starts;
    if (one === undefined || other === undefined) return "";
    this.#answer = new AgreedAnswer(this.#answerKeys, [one, other]);
    let text = "";
    for (const { machine, piece } of this.#early.splice(0)) text += await this.#answer.read(machine, piece);
    return text;
  }

  async piece(machine: string, piece: Bytes): Promise<string> {
    if (this.#answer !== null) return this.#answer.read(machine, piece);
    this.#early.push({ machine, piece });
    return "";
  }

  left(machine: string): "goes-on" | "starts-over" {
    if (this.#answer === null) {
      this.#starts = this.#starts.filter((start) => start.machine !== machine);
      this.#early = this.#early.filter((early) => early.machine !== machine);
      return "goes-on";
    }
    const isWriting = this.#answer.machines.includes(machine) && !this.#toReplace.includes(machine);
    if (!isWriting) return "goes-on";
    this.#toReplace.push(machine);
    if (this.#toReplace.length < this.#answer.machines.length) return "goes-on";
    this.startOver();
    return "starts-over";
  }

  startOver(): void {
    this.#answer = null;
    this.#starts = [];
    this.#early = [];
    this.#toReplace = [];
  }

  #takeOver(answer: AgreedAnswer, start: AnswerStart): string {
    const machine = this.#toReplace.shift();
    if (machine === undefined) throw new PrivateQuestionError("outside-the-pair");
    answer.replace(machine, start);
    return "";
  }
}
