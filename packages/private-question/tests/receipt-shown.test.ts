import test from "node:test";
import assert from "node:assert";
import { randomBytes, textBytes, toBase64 } from "../bytes.ts";
import { checkReceipt, checkShown, fingerprintsOf, leafOf, pairOf, readEither, readReceipt, readShown, statementOf, writeReceipt, writeShown } from "../receipt/index.ts";
import type { Shown, ShownVerdict } from "../receipt/index.ts";
import { writeQuestion } from "../question.ts";
import { aQuestion } from "./a-question.ts";
import { anAnswer, answered } from "./a-receipt.ts";

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

test("the fingerprints and the leaf match values worked out by another program", async () => {
  const question = aQuestion();
  const sent = textBytes('{"hello":"world"}');
  const answer = anAnswer({ words: textBytes("Ça va") });

  const made = await fingerprintsOf({ question, sent }, answer);
  const receipt = { ...made, model: question.model, machines: pairOf("02".repeat(32), "01".repeat(32)), at: 1_800_000_000 };
  const statement = await statementOf(receipt);

  assert.deepEqual([made.question, made.request, made.answer, statement.rest, await leafOf(statement)].map(hex), [
    "03003485588a4e7b13dbb15dc6a87e4392790facff5d691b2cee4c02b6c3664d",
    "033d9cf3b607996ccfd1c6c81eeb3a94c29b92539a696bee68c26b12b166861d",
    "32e8266f08d463a654276808763a56203c51dbe94c012716519899e01dca6945",
    "67f3e083a121c1cb669b49d5327ad41a2fda9270056c222af2517ace9b7ed54b",
    "f6d4406f619a4ec34257a984d0601e23c773eb97890c8eaca24a6f7fa5627055",
  ]);
});

test("whoever is shown the question and the answer can tell they are the ones", async () => {
  const { shown } = await answered();

  assert.equal(await checkShown(shown), "good");
});

const otherQuestion = (changes: Parameters<typeof aQuestion>[0]) => writeQuestion(aQuestion(changes));
const swaps: [string, Partial<Shown>, ShownVerdict][] = [
  ["another seed", { sent: otherQuestion({ seed: 5n }) }, "another-question"],
  ["one more word in the question", { sent: otherQuestion({ conversation: { kind: "text", turns: [{ from: "user", text: "Is it?" }] } }) }, "another-question"],
  ["another request", { sent: otherQuestion({ requestId: randomBytes(32) }) }, "another-question"],
  ["another word in the answer", { answer: anAnswer({ words: textBytes("It is serious.") }) }, "another-answer"],
  ["another ending", { answer: anAnswer({ ending: "stopped" }) }, "another-answer"],
  ["other work behind the answer", { answer: anAnswer({ work: randomBytes(32) }) }, "another-answer"],
];

for (const [what, swap, verdict] of swaps) {
  test(`showing ${what} is caught`, async () => {
    const { shown } = await answered();

    assert.equal(await checkShown({ ...shown, ...swap }), verdict);
  });
}

test("a receipt for another request is caught", async () => {
  const { shown } = await answered();

  assert.equal(await checkShown({ ...shown, receipt: { ...shown.receipt, request: randomBytes(32) } }), "another-question");
});

test("a receipt naming another model than the question asked for is caught", async () => {
  const { shown } = await answered();

  assert.equal(await checkShown({ ...shown, receipt: { ...shown.receipt, model: "cd".repeat(32) } }), "another-model");
});

test("the same words asked twice leave nothing alike", async () => {
  const [one, other] = await Promise.all([answered({ question: aQuestion({ salt: randomBytes(32) }) }), answered({ question: aQuestion({ salt: randomBytes(32) }) })]);
  const marks = ({ shown: { receipt } }: typeof one) => [receipt.question, receipt.request, receipt.answer].map(hex);

  assert.equal(new Set([...marks(one), ...marks(other)]).size, 6);
});

test("a kept file gives back a receipt that still checks out", async () => {
  const { shown, bundle, registry } = await answered();

  const again = readShown(writeShown(shown));

  assert.deepEqual(again, { version: 1, ...shown });
  assert.equal(await checkReceipt(again, bundle, registry), "good");
});

test("a receipt handed on without the words holds none of them", async () => {
  const { shown, bundle, registry } = await answered();
  const { salt } = aQuestion();

  const file = writeReceipt(shown);

  assert.equal(await checkReceipt(readReceipt(file), bundle, registry), "good");
  const secrets = [shown.sent, shown.answer.words, shown.answer.work, salt].map(toBase64);
  assert.deepEqual(secrets.map((secret) => file.includes(secret)), [false, false, false, false]);
  assert.deepEqual(secrets.slice(0, 3).map((secret) => writeShown(shown).includes(secret)), [true, true, true]);
});

const damaged = async (change: (file: Record<string, unknown>) => unknown) => JSON.stringify(change(JSON.parse(writeReceipt((await answered()).shown))));
const damages: [string, (file: Record<string, unknown>) => unknown][] = [
  ["of another version", (file) => ({ ...file, version: 2 })],
  ["with a short signature", (file) => ({ ...file, signatures: ["AAAA", "AAAA"] })],
  ["that doesn't say whether it is in a block", ({ block: _, ...file }) => file],
  ["that is a list", () => []],
];

for (const [what, change] of damages) {
  test(`a file ${what} is refused`, async () => {
    const file = await damaged(change);

    assert.throws(() => readReceipt(file), { refusal: "not-a-receipt" });
  });
}

test("a file that isn't JSON is refused", () => {
  assert.throws(() => readReceipt("{"), { refusal: "not-a-receipt" });
});

test("whoever is given a file needn't know which of the two it is", async () => {
  const { shown } = await answered();
  const waiting = { ...shown, block: null };
  const { sent: _sent, answer: _answer, ...receiptAlone } = waiting;

  assert.deepEqual(readEither(writeShown(waiting)), { version: 1, ...waiting });
  assert.deepEqual(readEither(writeReceipt(waiting)), { version: 1, ...receiptAlone });
});

test("a file whose words are damaged isn't taken for a receipt that has none", async () => {
  const { shown } = await answered();
  const file = JSON.stringify({ ...JSON.parse(writeShown(shown)), sent: "not base64!" });

  assert.throws(() => readEither(file), { refusal: "not-a-receipt" });
});
