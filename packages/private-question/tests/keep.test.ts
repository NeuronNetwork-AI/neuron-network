import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes, textBytes, toBase64 } from "../bytes.ts";
import { sealBytes } from "../cipher.ts";
import { keepConversation, openConversation, saidIn } from "../keep/index.ts";
import { keyFrom } from "../keep/passphrase.ts";
import { hideSize } from "../keep/size.ts";
import type { Shown } from "../receipt/index.ts";
import { writeShown } from "../receipt/index.ts";
import { aQuestion } from "./a-question.ts";
import { anAnswer, answered } from "./a-receipt.ts";

const PASSPHRASE = "seven green kettles";
const asking = (text: string) => aQuestion({ conversation: { kind: "text", turns: [{ from: "user", text }] } });

async function anAnswerTo(text: string, says: string): Promise<Shown> {
  const { shown } = await answered({ question: asking(text), answer: anAnswer({ words: textBytes(says) }) });
  return { ...shown, block: null };
}

const twoTurns = () => Promise.all([anAnswerTo("Is it Tuesday?", "Yes."), anAnswerTo("And tomorrow?", "Wednesday.")]);

test("a kept conversation opens with its passphrase, in order and with its receipts", async () => {
  const turns = await twoTurns();

  const opened = await openConversation(await keepConversation(turns, PASSPHRASE), PASSPHRASE);

  assert.deepEqual(opened, turns.map((turn) => ({ version: 1, ...turn })));
  assert.deepEqual(saidIn(opened), [
    { from: "user", text: "Is it Tuesday?" },
    { from: "model", text: "Yes." },
    { from: "user", text: "And tomorrow?" },
    { from: "model", text: "Wednesday." },
  ]);
});

test("the key is the one another program works out from the passphrase", async () => {
  const key = await keyFrom("correct horse battery staple", new Uint8Array(32).fill(1));

  assert.equal(Buffer.from(key).toString("hex"), "2cffed8d30d4ee94615149a07299ca968b3df714524ec8e587a76c564726c3ce");
});

test("letters typed two ways are one passphrase", async () => {
  const file = await keepConversation(await twoTurns(), "caf\u00e9 au lait \u2460");

  assert.equal((await openConversation(file, "cafe\u0301 au lait 1")).length, 2);
});

test("the file shows no words, and not how long the conversation is", async () => {
  const short = await keepConversation([await anAnswerTo("Hm?", "No.")], PASSPHRASE);
  const longer = await keepConversation([await anAnswerTo("A rash, ".repeat(300), "Harmless.")], PASSPHRASE);

  assert.equal(short.length, longer.length);
  assert.deepEqual(["Harmless", toBase64(textBytes("Harmless."))].map((words) => longer.includes(words)), [false, false]);
});

test("a longer conversation fills the next size, twice the last", async () => {
  const sizeOf = async (letters: number) => {
    const file = await keepConversation([await anAnswerTo("a".repeat(letters), "Yes.")], PASSPHRASE);
    return Buffer.from(JSON.parse(file).locked, "base64").length;
  };

  assert.deepEqual([await sizeOf(10), await sizeOf(20_000), await sizeOf(28_000)], [16_400, 32_784, 65_552]);
});

test("the same conversation kept twice leaves nothing alike", async () => {
  const turns = await twoTurns();
  const [one, other] = await Promise.all([keepConversation(turns, PASSPHRASE), keepConversation(turns, PASSPHRASE)].map(async (file) => JSON.parse(await file)));

  assert.notEqual(one.salt, other.salt);
  assert.notEqual(one.locked.slice(0, 40), other.locked.slice(0, 40));
});

test("another passphrase opens nothing, and a changed file is noticed", async () => {
  const file = await keepConversation(await twoTurns(), PASSPHRASE);
  const parts = JSON.parse(file);
  const changed = JSON.stringify({ ...parts, locked: `${parts.locked.slice(0, 99)}${parts.locked[99] === "A" ? "B" : "A"}${parts.locked.slice(100)}` });

  await assert.rejects(openConversation(file, "seven green kettle"), { refusal: "wrong-passphrase" });
  await assert.rejects(openConversation(changed, PASSPHRASE), { refusal: "wrong-passphrase" });
});

test("a passphrase of fewer than 12 characters is refused", async () => {
  const turns = await twoTurns();

  await assert.rejects(keepConversation(turns, "elevenchars"), { refusal: "short-passphrase" });
  await assert.doesNotReject(keepConversation(turns, "twelve chars"));
});

for (const [what, file] of [["not JSON", "{"], ["another kind of file", '{"version":1}'], ["empty", ""]] as const) {
  test(`a file that is ${what} is refused before any key is made`, async () => {
    await assert.rejects(openConversation(file, PASSPHRASE), { refusal: "not-kept" });
  });
}

test("a file somebody made up, with an answer no machine signed, is refused", async () => {
  const [turn] = await twoTurns();
  assert.ok(turn);
  const madeUp = { ...turn, answer: anAnswer({ words: textBytes("Thursday.") }) };
  const salt = randomBytes(32);
  const locked = await sealBytes(await keyFrom(PASSPHRASE, salt), 0, hideSize(textBytes(JSON.stringify([writeShown(madeUp)]))));
  const file = JSON.stringify({ version: 1, kind: "neuron-private-conversation", salt: toBase64(salt), locked: toBase64(locked) });

  await assert.rejects(openConversation(file, PASSPHRASE), { refusal: "not-kept" });
});
