import test from "node:test";
import assert from "node:assert";
import { found } from "../../../tests/shared/found.ts";
import { textBytes } from "../bytes.ts";
import { AgreedAnswer } from "../index.ts";
import { aPair, closing, end, send, startOf, writerOf } from "./a-pair.ts";
import { refusedAs } from "./a-question.ts";

test("a word is shown only once both machines have sent it", async () => {
  const { answer, one, other } = await aPair();

  assert.strictEqual(await send(answer, one, "It is probably harmless."), "");
  assert.strictEqual(await send(answer, other, "It is "), "It is ");
  assert.strictEqual(await send(answer, other, "probably harmless. See"), "probably harmless.");
  assert.strictEqual(await send(answer, one, " See"), " See");
  assert.strictEqual(answer.agreement, "writing");
});

test("nothing is shown from the point where the two machines differ", async () => {
  const { answer, one, other } = await aPair();
  await send(answer, one, "It is harmless.");

  assert.strictEqual(await send(answer, other, "It is serious."), "It is ");
  assert.strictEqual(answer.agreement, "disagreed");
  assert.strictEqual(await send(answer, one, " Wait."), "");
  assert.strictEqual(await send(answer, other, " Wait."), "");
  assert.strictEqual(answer.whole, null);
});

test("two answers with the same words agree once both have ended in the same way", async () => {
  const { answer, one, other } = await aPair();
  await send(answer, one, "Yes.");
  await send(answer, other, "Yes.");
  await end(answer, one);
  assert.strictEqual(answer.agreement, "writing");
  await end(answer, other);

  assert.strictEqual(answer.agreement, "agreed");
  assert.deepStrictEqual(answer.whole, { words: textBytes("Yes."), ending: "finished", work: new Uint8Array(32).fill(5) });
});

test("the same words don't agree when they ended or were worked out differently", async () => {
  for (const different of [closing({ ending: "longest" }), closing({ work: new Uint8Array(32).fill(6) })]) {
    const { answer, one, other } = await aPair();
    await send(answer, one, "Yes.");
    await send(answer, other, "Yes.");
    await end(answer, one);
    await end(answer, other, different);
    assert.strictEqual(answer.agreement, "disagreed");
  }
});

test("a machine that ends early disagrees with one that writes on, whichever comes in last", async () => {
  for (const [ends, writesOn] of [["one", "other"], ["other", "one"]] as const) {
    const early = await aPair();
    await send(early.answer, early[writesOn], "Yes, but see a doctor.");
    await send(early.answer, early[ends], "Yes");
    await end(early.answer, early[ends]);
    assert.strictEqual(early.answer.agreement, "disagreed", ends);

    const late = await aPair();
    await send(late.answer, late[ends], "Yes");
    await end(late.answer, late[ends]);
    assert.strictEqual(await send(late.answer, late[writesOn], "Yes, but"), "Yes");
    assert.strictEqual(late.answer.agreement, "disagreed", ends);
  }
});

test("a machine that takes over writes from the start, and the words go on where they stopped", async () => {
  const { answer, one, other, answerKeys } = await aPair();
  await send(answer, one, "It is probably harmless.");
  await send(answer, other, "It is ");
  const third = await writerOf(answerKeys, "machine-2");
  answer.replace("machine-1", startOf(third));

  assert.strictEqual(await send(answer, third, "It "), "");
  assert.strictEqual(await send(answer, third, "is probably"), "probably");
  assert.deepStrictEqual(answer.machines, ["machine-0", "machine-2"]);
  await assert.rejects(send(answer, other, "more"), refusedAs("outside-the-pair"));
});

test("a machine that takes over and writes other words disagrees, also on words already shown", async () => {
  for (const said of ["It was", "It is not"]) {
    const { answer, one, other, answerKeys } = await aPair();
    await send(answer, one, "It is probably harmless.");
    await send(answer, other, "It is probably");
    const third = await writerOf(answerKeys, "machine-2");
    answer.replace("machine-1", startOf(third));
    assert.strictEqual(await send(answer, third, said), "");
    assert.strictEqual(answer.agreement, "disagreed");
  }
});

test("words already shown hold when both machines have been replaced since", async () => {
  const { answer, one, other, answerKeys } = await aPair();
  await send(answer, one, "It is harmless.");
  await send(answer, other, "It is harmless.");
  const [third, fourth] = [await writerOf(answerKeys, "machine-2"), await writerOf(answerKeys, "machine-3")];
  answer.replace("machine-0", startOf(third));
  answer.replace("machine-1", startOf(fourth));

  assert.strictEqual(await send(answer, third, "It is serious."), "");
  assert.strictEqual(answer.agreement, "disagreed");
});

test("the last piece of a machine that has just been replaced counts for nothing", async () => {
  const { answer, one, other, answerKeys } = await aPair();
  await send(answer, one, "It is harmless.");
  await send(answer, other, "It is");
  const [third, fourth] = [await writerOf(answerKeys, "machine-2"), await writerOf(answerKeys, "machine-3")];
  answer.replace("machine-1", startOf(third));
  third.stream.write(textBytes("It was"));
  const late = answer.read("machine-2", found(await third.stream.next()));
  answer.replace("machine-2", startOf(fourth));

  assert.deepStrictEqual([await late, answer.agreement], ["", "writing"]);
  assert.strictEqual(await send(answer, fourth, "It is harmless."), " harmless.");
});

test("the two answers have to come from two different machines of the group", async () => {
  const { answer, one, answerKeys } = await aPair();
  const outsider = { machine: "stranger", nonce: new Uint8Array(32) };

  assert.throws(() => new AgreedAnswer(answerKeys, [startOf(one), startOf(one)]), refusedAs("same-machine-twice"));
  assert.throws(() => new AgreedAnswer(answerKeys, [startOf(one), outsider]), refusedAs("outside-the-group"));
  assert.throws(() => answer.replace("machine-1", startOf(one)), refusedAs("same-machine-twice"));
  assert.throws(() => answer.replace("machine-1", outsider), refusedAs("outside-the-group"));
  assert.throws(() => answer.replace("machine-5", outsider), refusedAs("outside-the-pair"));
});

test("a character split between two pieces is shown whole, and bytes that are no letters are compared as bytes", async () => {
  const split = await aPair();
  const smile = textBytes("🙂");
  for (const writer of [split.one, split.other]) assert.strictEqual(await send(split.answer, writer, smile.slice(0, 2)), "");
  await send(split.answer, split.one, smile.slice(2));
  assert.strictEqual(await send(split.answer, split.other, smile.slice(2)), "🙂");

  const alike = await aPair();
  await send(alike.answer, alike.one, Uint8Array.of(0x41, 0xff));
  await send(alike.answer, alike.other, Uint8Array.of(0x41, 0xfe));
  assert.strictEqual(alike.answer.agreement, "disagreed");
});
