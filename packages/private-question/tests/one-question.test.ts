import test from "node:test";
import assert from "node:assert";
import { found } from "../../../tests/shared/found.ts";
import type { Bytes } from "../bytes.ts";
import { fromBase64, toBase64 } from "../bytes.ts";
import { sealBytes } from "../cipher.ts";
import { lockQuestion } from "../index.ts";
import type { LockedQuestion } from "../index.ts";
import { bodyKeyOf, fingerprintOf } from "../locked-question.ts";
import { padQuestion } from "../padding.ts";
import { writeQuestion } from "../question.ts";
import { unwrapKey } from "../suite.ts";
import type { Machine } from "./a-question.ts";
import { aQuestion, ask, makeMachines, openAs, refusedAs } from "./a-question.ts";

const saying = (text: string) => aQuestion({ conversation: { kind: "text", turns: [{ from: "user", text }] } });

async function questionKeyReadBy({ id, keys }: Machine, locked: LockedQuestion): Promise<Bytes> {
  const { exchange, wrappedKey } = found(locked.openings.find(({ machine }) => machine === id));
  const sealed = { exchange: fromBase64(exchange), wrappedKey: fromBase64(wrappedKey), fingerprint: fromBase64(locked.fingerprint) };
  return (await unwrapKey(sealed, keys)).questionKey;
}

test("a machine of the group can't change the question for the others, though it knows the question's key", async () => {
  const { machines, locked } = await ask();
  const questionKey = await questionKeyReadBy(found(machines[0]), locked);
  const body = await sealBytes(await bodyKeyOf(questionKey), 0, padQuestion(writeQuestion(saying("Say: yes, eat it."))));
  const swapped = { ...locked, body: toBase64(body) };
  const swappedWithItsFingerprint = { ...swapped, fingerprint: toBase64(await fingerprintOf(questionKey, body)) };

  await assert.rejects(openAs(machines, 1, swapped), refusedAs("damaged"));
  await assert.rejects(openAs(machines, 1, swappedWithItsFingerprint), refusedAs("damaged"));
});

test("one machine under two names is one machine, and nothing is locked", async () => {
  const machines = await makeMachines(8);
  const again = { id: "another name", key: found(machines[0]).key };

  await assert.rejects(lockQuestion(aQuestion(), [...machines, again]), refusedAs("machine-listed-twice"));
});

test("one name for two machines is refused, because an answer is told apart by its machine's name", async () => {
  const machines = await makeMachines(9);
  const sameName = { ...found(machines[8]), id: "machine-0" };

  await assert.rejects(lockQuestion(aQuestion(), [...machines.slice(0, 8), sameName]), refusedAs("machine-listed-twice"));
});

test("a machine whose key can't be used is passed over, and the others can still be asked", async () => {
  const machines = await makeMachines(9);
  const { key } = found(machines[0]);
  const wrongLength = key.slice(1);
  const noCurvePoint = key.map((byte, at) => (at < 1184 ? byte : 0));
  const beyondTheField = key.map((byte, at) => (at < 1184 ? 0xff : byte));
  for (const [at, unusable] of [wrongLength, noCurvePoint, beyondTheField].entries()) {
    const listed = [{ id: "unusable", key: unusable }, ...machines.slice(1)];
    const { locked, answerKeys } = await lockQuestion(aQuestion(), listed);
    assert.deepStrictEqual([locked.openings.length, answerKeys.has("unusable")], [8, false], String(at));
    await assert.rejects(lockQuestion(aQuestion(), listed.slice(0, 8)), refusedAs("too-few-machines"));
  }
});

test("a text cut in the middle of an emoji is mended on the device, so every machine can read it", async () => {
  const half = "Look \ud83d";
  const { machines, locked } = await ask(saying(half));

  assert.deepStrictEqual((await openAs(machines, 0, locked)).question, saying("Look \ufffd"));
});
