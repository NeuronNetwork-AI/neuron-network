import type { Bytes } from "./bytes.ts";
import { randomBytes, toBase64 } from "./bytes.ts";
import { AnswerReader } from "./answer-reader.ts";
import { sealBytes } from "./cipher.ts";
import { PrivateQuestionError } from "./errors.ts";
import type { ApprovedMachine } from "./group.ts";
import { LARGEST_GROUP, SMALLEST_GROUP, inRandomOrder } from "./group.ts";
import type { LockedQuestion } from "./locked-question.ts";
import { bodyKeyOf, fingerprintOf } from "./locked-question.ts";
import { padQuestion } from "./padding.ts";
import type { PrivateQuestion } from "./question.ts";
import { writeQuestion } from "./question.ts";
import type { QuestionSecret, Wrapped } from "./suite.ts";
import { SUITE, wrapKey } from "./suite.ts";

export type AnswerKeys = ReadonlyMap<string, Bytes>;
export type AnswerStart = { readonly machine: string; readonly nonce: Bytes };

async function wrapForGroup(secret: QuestionSecret, approved: readonly ApprovedMachine[]): Promise<(Wrapped & { id: string })[]> {
  const wraps: (Wrapped & { id: string })[] = [];
  for (const { id, key } of inRandomOrder(approved)) {
    if (wraps.length === LARGEST_GROUP) break;
    const wrapped = await wrapKey(secret, key);
    if (wrapped !== null) wraps.push({ id, ...wrapped });
  }
  if (wraps.length < SMALLEST_GROUP) throw new PrivateQuestionError("too-few-machines");
  return wraps;
}

export async function lockQuestion(question: PrivateQuestion, approved: readonly ApprovedMachine[]): Promise<{ locked: LockedQuestion; sent: Bytes; answerKeys: AnswerKeys }> {
  const questionKey = randomBytes(32);
  const sent = writeQuestion(question);
  const body = await sealBytes(await bodyKeyOf(questionKey), 0, padQuestion(sent));
  const fingerprint = await fingerprintOf(questionKey, body);
  const wraps = await wrapForGroup({ questionKey, fingerprint }, approved);
  const openings = wraps.map(({ id, exchange, wrappedKey }) => ({ machine: id, exchange: toBase64(exchange), wrappedKey: toBase64(wrappedKey) }));
  return {
    locked: { suite: SUITE, openings, fingerprint: toBase64(fingerprint), body: toBase64(body) },
    sent,
    answerKeys: new Map(wraps.map(({ id, answerKey }) => [id, answerKey])),
  };
}

function readerFor(answerKeys: AnswerKeys, { machine, nonce }: AnswerStart): Promise<AnswerReader> {
  const answerKey = answerKeys.get(machine);
  if (answerKey === undefined) throw new PrivateQuestionError("outside-the-group");
  return AnswerReader.open(answerKey, nonce);
}

export async function readPair(answerKeys: AnswerKeys, [first, second]: readonly [AnswerStart, AnswerStart]): Promise<[AnswerReader, AnswerReader]> {
  if (first.machine === second.machine) throw new PrivateQuestionError("same-machine-twice");
  return [await readerFor(answerKeys, first), await readerFor(answerKeys, second)];
}
