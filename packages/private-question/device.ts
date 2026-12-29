import type { Bytes } from "./bytes.ts";
import { randomBytes, toBase64 } from "./bytes.ts";
import { AnswerReader } from "./answer-reader.ts";
import { sealBytes } from "./cipher.ts";
import { PrivateQuestionError } from "./errors.ts";
import type { ApprovedMachine } from "./group.ts";
import { pickGroup } from "./group.ts";
import type { LockedQuestion } from "./locked-question.ts";
import { bodyKeyOf, keyFingerprintOf } from "./locked-question.ts";
import { padQuestion } from "./padding.ts";
import type { PrivateQuestion } from "./question.ts";
import { writeQuestion } from "./question.ts";
import { SUITE, wrapKey } from "./suite.ts";

export type AnswerKeys = ReadonlyMap<string, Bytes>;
export type AnswerStart = { readonly machine: string; readonly nonce: Bytes };

export async function lockQuestion(question: PrivateQuestion, approved: readonly ApprovedMachine[]): Promise<{ locked: LockedQuestion; answerKeys: AnswerKeys }> {
  const group = pickGroup(approved);
  const questionKey = randomBytes(32);
  const keyFingerprint = await keyFingerprintOf(questionKey);
  const body = await sealBytes(await bodyKeyOf(questionKey), 0, padQuestion(writeQuestion(question)));
  const wraps = await Promise.all(group.map(async ({ id, key }) => ({ id, ...(await wrapKey(questionKey, key)) })));
  const openings = wraps.map(({ id, exchange, wrappedKey }) => ({ machine: id, exchange: toBase64(exchange), wrappedKey: toBase64(wrappedKey) }));
  return {
    locked: { suite: SUITE, openings, keyFingerprint: toBase64(keyFingerprint), body: toBase64(body) },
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
