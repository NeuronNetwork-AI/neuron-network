import assert from "node:assert/strict";
import { test } from "node:test";
import { textBytes } from "../bytes.ts";
import { fingerprintsOf, isSignedBy, leafOf } from "../receipt/index.ts";
import { writeQuestion } from "../question.ts";
import { anAnswer, ANSWERED_AT } from "./a-receipt.ts";
import { NAMES } from "./a-signature.ts";
import { KNOWN, testedOn } from "./a-tested-machine.ts";

const WITHOUT_PROOF = { passed: false, proof: null };
const another = anAnswer({ words: textBytes("It is nothing.") });

test("a machine that writes the known answer and signs it passes", async () => {
  assert.deepEqual(await testedOn(), { passed: true });
});

test("a machine that writes and signs another answer fails, and its own signature proves it to anybody", async () => {
  const verdict = await testedOn({ writes: another });

  assert.ok(!verdict.passed && verdict.proof !== null);
  const { question, answer, machine, machines, at, signed } = verdict.proof;
  const right = await fingerprintsOf({ question, sent: writeQuestion(question) }, answer);
  assert.deepEqual([machine, at, machines.includes(machine)], [NAMES[0], ANSWERED_AT, true]);
  assert.deepEqual(answer, KNOWN.answer);
  assert.ok(isSignedBy(machine, await leafOf(signed.statement), signed.signature));
  assert.deepEqual(signed.statement.question, right.question);
  assert.notDeepEqual(signed.statement.answer, right.answer);
});

for (const [named, behaviour] of [
  ["signs the right answer and sends other words", { writes: another, signs: KNOWN.answer }],
  ["signs the right answer and sends only part of it", { spoils: (pieces: unknown[]) => pieces.slice(0, 1) }],
  ["signs the right answer and sends pieces out of order", { spoils: (pieces: unknown[]) => pieces.toReversed() }],
  ["signs the right answer and ends it with other work", { writes: anAnswer({ work: new Uint8Array(32).fill(6) }), signs: KNOWN.answer }],
  ["sends the right answer with a signature that isn't its own", { change: (signed: object) => ({ ...signed, signature: new Uint8Array(64) }) }],
] as const) {
  test(`a machine that ${named} fails, and nothing is held against it that nobody could check`, async () => {
    assert.deepEqual(await testedOn(behaviour as Parameters<typeof testedOn>[0]), WITHOUT_PROOF);
  });
}

test("a signature about some other question proves nothing about this one", async () => {
  const elsewhere = await testedOn({ writes: another });
  assert.ok(!elsewhere.passed && elsewhere.proof !== null);
  const { signed } = elsewhere.proof;

  assert.deepEqual(await testedOn({ change: () => signed }), WITHOUT_PROOF);
});
