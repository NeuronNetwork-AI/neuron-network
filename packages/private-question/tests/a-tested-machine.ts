import { found } from "../../../tests/shared/found.ts";
import type { Bytes } from "../bytes.ts";
import { AnswerStream, openQuestion, signAnswer } from "../index.ts";
import { Trial } from "../known/index.ts";
import type { Verdict } from "../known/index.ts";
import type { Signed } from "../pair/sign.ts";
import type { WholeAnswer } from "../receipt/index.ts";
import { fingerprintsOf } from "../receipt/index.ts";
import { aQuestion, makeMachines } from "./a-question.ts";
import { anAnswer, ANSWERED_AT } from "./a-receipt.ts";
import { GROUP, NAMES } from "./a-signature.ts";

export type Behaviour = { readonly writes?: WholeAnswer; readonly signs?: WholeAnswer; readonly spoils?: (pieces: Bytes[]) => Bytes[]; readonly change?: (signed: Signed) => Signed };

async function piecesOf(stream: AnswerStream, { words, ...closing }: WholeAnswer): Promise<Bytes[]> {
  stream.write(words);
  stream.finish(closing);
  const pieces: Bytes[] = [];
  for (let piece = await stream.next(); piece !== null; piece = await stream.next()) pieces.push(piece);
  return pieces;
}

export const KNOWN = { question: aQuestion(), answer: anAnswer() };

export async function testedOn({ writes = KNOWN.answer, signs = writes, spoils = (pieces) => pieces, change = (signed) => signed }: Behaviour = {}): Promise<Verdict> {
  const machines = await makeMachines(8);
  const approved = machines.map(({ key }, at) => ({ id: found(NAMES[at]), key }));
  const trial = await Trial.of(found(approved[0]), KNOWN, approved);
  const inMachine = await openQuestion(trial.locked, found(NAMES[0]), found(machines[0]).keys);
  const stream = await AnswerStream.open(inMachine.answerKey);
  await trial.started(stream.nonce);
  for (const piece of spoils(await piecesOf(stream, writes))) await trial.read(piece);
  const request = trial.signRequest(ANSWERED_AT);
  const written = { fingerprints: await fingerprintsOf(inMachine, signs), model: inMachine.question.model };
  const signed = await signAnswer({ ...found(GROUP[0]), group: NAMES.slice(0, 8) }, written, request, ANSWERED_AT);
  return trial.judge(change(signed), request);
}
