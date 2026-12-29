import test from "node:test";
import assert from "node:assert";
import type { Bytes } from "../bytes.ts";
import { AgreedAnswer, acceptAnswer, lockQuestion, openQuestion, signAnswer } from "../index.ts";
import type { AnswerStart, Delivered, SignRequest } from "../index.ts";
import { fingerprintsOf } from "../receipt/index.ts";
import type { RegistryEntry } from "../receipt/index.ts";
import { found } from "../../../tests/shared/found.ts";
import { closing, end, send, startOf, writerOf } from "./a-pair.ts";
import type { Writer } from "./a-pair.ts";
import { aQuestion, makeMachines, refusedAs } from "./a-question.ts";
import { ANSWERED_AT, entryFor } from "./a-receipt.ts";
import { GROUP, NAMES } from "./a-signature.ts";

const [ONE, OTHER, THIRD] = [found(GROUP[0]), found(GROUP[1]), found(GROUP[2])];
const REGISTRY = GROUP.map((signer) => entryFor(signer));
const PAIR: SignRequest = { machines: [ONE.machine, OTHER.machine], at: ANSWERED_AT };

async function answeredByTwo() {
  const machines = (await makeMachines(8)).map((machine, at) => ({ ...machine, id: found(NAMES[at]) }));
  const { locked, sent, answerKeys } = await lockQuestion(aQuestion(), machines);
  const inMachine = await openQuestion(locked, ONE.machine, found(machines[0]).keys);
  const writers = [await writerOf(answerKeys, ONE.machine), await writerOf(answerKeys, OTHER.machine)];
  const words = new TextEncoder().encode("Yes.");
  const written = { fingerprints: await fingerprintsOf(inMachine, { words, ...closing() }), model: inMachine.question.model };
  return { asked: { question: aQuestion(), sent }, answerKeys, writers, written };
}

type Answered = Awaited<ReturnType<typeof answeredByTwo>>;
const starts = (writers: readonly Writer[]): [AnswerStart, AnswerStart] => [startOf(found(writers[0])), startOf(found(writers[1]))];

async function readWhole({ answerKeys, writers }: Answered): Promise<AgreedAnswer> {
  const answer = new AgreedAnswer(answerKeys, starts(writers));
  for (const writer of writers) await send(answer, writer, "Yes.");
  for (const writer of writers) await end(answer, writer);
  return answer;
}

async function signaturesBy({ written }: Answered, request: SignRequest): Promise<Map<string, Bytes>> {
  const signed = [ONE, OTHER].map(async ({ machine, key }) => [machine, (await signAnswer({ machine, key, group: NAMES }, written, request, request.at)).signature] as const);
  return new Map(await Promise.all(signed));
}

async function verdictOn(change: (delivered: Delivered) => Delivered, registry: readonly RegistryEntry[] = REGISTRY): Promise<string> {
  const answered = await answeredByTwo();
  const delivered = change({ at: ANSWERED_AT, signatures: await signaturesBy(answered, PAIR) });
  return (await acceptAnswer(answered.asked, await readWhole(answered), delivered, registry)).verdict;
}

test("the device takes an answer that both machines it read have signed", async () => {
  assert.strictEqual(await verdictOn((delivered) => delivered), "good");
});

test("the device refuses a time, a signature or a machine that doesn't fit what it read", async () => {
  assert.strictEqual(await verdictOn(({ at, signatures }) => ({ at: at + 1, signatures })), "wrong-signature");
  assert.strictEqual(await verdictOn(({ at }) => ({ at, signatures: new Map() })), "wrong-signature");
  const swapped = ({ at, signatures }: Delivered) => ({ at, signatures: new Map([[ONE.machine, found(signatures.get(OTHER.machine))], [OTHER.machine, found(signatures.get(ONE.machine))]]) });
  assert.strictEqual(await verdictOn(swapped), "wrong-signature");
});

test("the device refuses an answer from a machine that is off the registry", async () => {
  assert.strictEqual(await verdictOn((delivered) => delivered, REGISTRY.filter(({ machine }) => machine !== OTHER.machine)), "machine-not-approved");
  const ended = [entryFor(ONE), entryFor(OTHER, { until: ANSWERED_AT })];
  assert.strictEqual(await verdictOn((delivered) => delivered, ended), "machine-not-approved");
});

test("an answer that isn't whole is not taken, whatever is signed", async () => {
  const answered = await answeredByTwo();
  const answer = new AgreedAnswer(answered.answerKeys, starts(answered.writers));
  for (const writer of answered.writers) await send(answer, writer, "Yes.");

  assert.deepStrictEqual(await acceptAnswer(answered.asked, answer, { at: ANSWERED_AT, signatures: await signaturesBy(answered, PAIR) }, REGISTRY), { verdict: "not-agreed" });
});

test("a machine signs only as one of two different machines of the group, at the time its own clock shows", async () => {
  const { written } = await answeredByTwo();
  const sign = (request: SignRequest, now = ANSWERED_AT) => signAnswer({ ...ONE, group: NAMES.slice(0, 2) }, written, request, now);

  await assert.rejects(sign({ machines: [OTHER.machine, THIRD.machine], at: ANSWERED_AT }), refusedAs("outside-the-pair"));
  await assert.rejects(sign({ machines: [ONE.machine, THIRD.machine], at: ANSWERED_AT }), refusedAs("outside-the-group"));
  await assert.rejects(sign({ machines: [ONE.machine, ONE.machine], at: ANSWERED_AT }), refusedAs("same-machine-twice"));
  await assert.rejects(sign(PAIR, ANSWERED_AT + 61), refusedAs("wrong-time"));
  await assert.rejects(sign(PAIR, ANSWERED_AT - 61), refusedAs("wrong-time"));
  assert.strictEqual((await sign(PAIR, ANSWERED_AT + 60)).signature.length, 64);
});
