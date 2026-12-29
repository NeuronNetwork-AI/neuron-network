import type { Bytes } from "../bytes.ts";
import { textBytes } from "../bytes.ts";
import { AgreedAnswer, AnswerStream } from "../index.ts";
import type { AnswerKeys, Closing } from "../index.ts";
import { found } from "../../../tests/shared/found.ts";
import { ask } from "./a-question.ts";

export const closing = (changes: Partial<Closing> = {}): Closing => ({ ending: "finished", work: new Uint8Array(32).fill(5), ...changes });

export type Writer = { readonly machine: string; readonly stream: AnswerStream };

export async function writerOf(answerKeys: AnswerKeys, machine: string): Promise<Writer> {
  return { machine, stream: await AnswerStream.open(found(answerKeys.get(machine))) };
}

export const startOf = ({ machine, stream: { nonce } }: Writer) => ({ machine, nonce });

export type Pair = { readonly one: Writer; readonly other: Writer; readonly answer: AgreedAnswer; readonly answerKeys: AnswerKeys };

export async function aPair(): Promise<Pair> {
  const { answerKeys } = await ask();
  const [one, other] = [await writerOf(answerKeys, "machine-0"), await writerOf(answerKeys, "machine-1")];
  return { one, other, answerKeys, answer: new AgreedAnswer(answerKeys, [startOf(one), startOf(other)]) };
}

export async function send(answer: AgreedAnswer, { machine, stream }: Writer, words: string | Bytes): Promise<string> {
  stream.write(typeof words === "string" ? textBytes(words) : words);
  return answer.read(machine, found(await stream.next()));
}

export async function end(answer: AgreedAnswer, { machine, stream }: Writer, how: Closing = closing()): Promise<string> {
  stream.finish(how);
  return answer.read(machine, found(await stream.next()));
}
