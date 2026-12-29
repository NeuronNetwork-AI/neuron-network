import test from "node:test";
import assert from "node:assert";
import { found } from "../../../tests/shared/found.ts";
import type { Bytes } from "../bytes.ts";
import { textBytes } from "../bytes.ts";
import { AnswerReader, AnswerStream, readPair } from "../index.ts";
import type { Asked } from "./a-question.ts";
import { ask, openAs, refusedAs } from "./a-question.ts";

const asked = await ask();

async function streamFrom({ machines, locked }: Asked, at: number): Promise<AnswerStream> {
  return AnswerStream.open((await openAs(machines, at, locked)).answerKey);
}

async function remaining(stream: AnswerStream): Promise<Bytes[]> {
  const pieces: Bytes[] = [];
  for (let piece = await stream.next(); piece !== null; piece = await stream.next()) pieces.push(piece);
  return pieces;
}

async function answerOf(text: string): Promise<{ stream: AnswerStream; pieces: Bytes[] }> {
  const stream = await streamFrom(asked, 0);
  stream.write(textBytes(text));
  stream.finish();
  return { stream, pieces: await remaining(stream) };
}

const readerOf = ({ nonce }: AnswerStream) => AnswerReader.open(found(asked.answerKeys.get("machine-0")), nonce);

async function readAll(reader: AnswerReader, pieces: readonly Bytes[]): Promise<string> {
  let text = "";
  for (const piece of pieces) text += (await reader.read(piece)).text;
  return text;
}

test("the device reads what each of the two machines wrote, as they write it", async () => {
  const [first, second] = [await streamFrom(asked, 0), await streamFrom(asked, 1)];
  const [one, other] = await readPair(asked.answerKeys, [
    { machine: "machine-0", nonce: first.nonce },
    { machine: "machine-1", nonce: second.nonce },
  ]);
  first.write(textBytes("It is "));
  assert.strictEqual((await one.read(found(await first.next()))).text, "It is ");
  assert.strictEqual((await one.read(found(await first.next()))).text, "");
  first.write(textBytes("not."));
  first.finish();
  assert.strictEqual((await one.read(found(await first.next()))).text, "not.");
  second.write(textBytes("Yes."));
  assert.strictEqual((await other.read(found(await second.next()))).text, "Yes.");
  assert.deepStrictEqual([one.complete, other.complete], [true, false]);
});

test("a character split between two pieces is read whole", async () => {
  const stream = await streamFrom(asked, 0);
  const [start, end] = [textBytes("🙂").slice(0, 2), textBytes("🙂").slice(2)];
  const reader = await readerOf(stream);
  stream.write(start);
  assert.strictEqual((await reader.read(found(await stream.next()))).text, "");
  stream.write(end);
  assert.strictEqual((await reader.read(found(await stream.next()))).text, "🙂");
});

test("answers of different lengths look the same: equal pieces, and as many of them", async () => {
  const lengths = new Map([[0, 40], [3, 40], [10_160, 40], [10_161, 160], [40_641, 640], [162_561, 2560], [650_241, 5120]]);
  for (const [letters, count] of lengths) {
    const { stream, pieces } = await answerOf("a".repeat(letters));
    assert.strictEqual(pieces.length, count, `${letters} letters`);
    assert.deepStrictEqual([...new Set(pieces.map((piece) => piece.length))], [272]);
    assert.strictEqual((await readAll(await readerOf(stream), pieces)).length, letters);
  }
});

test("a machine that is still thinking sends pieces of the same size", async () => {
  const stream = await streamFrom(asked, 0);
  assert.strictEqual(found(await stream.next()).length, 272);
});

test("an answer cut short is not complete", async () => {
  const { stream, pieces } = await answerOf("a".repeat(600));
  const reader = await readerOf(stream);
  await readAll(reader, pieces.slice(0, 2));
  assert.strictEqual(reader.complete, false);
  await readAll(reader, pieces.slice(2, 3));
  assert.strictEqual(reader.complete, true);
});

test("pieces dropped, repeated or changed on the way are refused", async () => {
  const { stream, pieces } = await answerOf("a".repeat(600));
  const [first, second] = [found(pieces[0]), found(pieces[1])];
  await assert.rejects(async () => (await readerOf(stream)).read(second), refusedAs("damaged"));
  await assert.rejects(async () => readAll(await readerOf(stream), [first, first]), refusedAs("damaged"));
  await assert.rejects(async () => (await readerOf(stream)).read(first.with(20, found(first[20]) ^ 1)), refusedAs("damaged"));
});

test("an answer counts only from two different machines of the group", async () => {
  const { nonce } = await streamFrom(asked, 0);
  const pairOf = (one: string, other: string) => readPair(asked.answerKeys, [{ machine: one, nonce }, { machine: other, nonce }]);
  await assert.rejects(pairOf("machine-0", "machine-0"), refusedAs("same-machine-twice"));
  await assert.rejects(pairOf("machine-0", "stranger"), refusedAs("outside-the-group"));
});

test("a machine can't pass its answer off as another machine's", async () => {
  const written = await streamFrom(asked, 1);
  const reader = await readerOf(written);
  await assert.rejects(async () => reader.read(found(await written.next())), refusedAs("damaged"));
});

test("a machine that answers the same question twice never repeats what it sends", async () => {
  const [one, other] = [await answerOf("Yes."), await answerOf("Yes.")];
  assert.notDeepStrictEqual(one.stream.nonce, other.stream.nonce);
  assert.notDeepStrictEqual(one.pieces[0], other.pieces[0]);
});

test("nothing can be added to a finished answer", async () => {
  const stream = await streamFrom(asked, 0);
  stream.finish();
  assert.throws(() => stream.write(textBytes("more")), /already finished/);
});

test("pieces that arrive together are read in order, and one that is refused doesn't spoil the rest", async () => {
  const { stream, pieces } = await answerOf("a".repeat(600));
  const reader = await readerOf(stream);
  const [first, second, third] = [found(pieces[0]), found(pieces[1]), found(pieces[2])];

  const read = await Promise.allSettled([reader.read(first), reader.read(third), reader.read(second), reader.read(third)]);

  assert.deepStrictEqual(read.map((one) => (one.status === "fulfilled" ? one.value.text.length : "refused")), [254, "refused", 254, 92]);
  assert.strictEqual(reader.complete, true);
});

test("the device sees exactly the bytes a machine wrote, also where they are no letters", async () => {
  const [markFirst, notLetters] = [Uint8Array.from([0xef, 0xbb, 0xbf, 0x41]), Uint8Array.from([0x41, 0xff])];
  const readBack = async (bytes: Bytes) => {
    const stream = await streamFrom(asked, 0);
    stream.write(bytes);
    return (await readerOf(stream)).read(found(await stream.next()));
  };

  assert.deepStrictEqual(await readBack(markFirst), { bytes: markFirst, text: "\ufeffA" });
  assert.deepStrictEqual((await readBack(notLetters)).bytes, notLetters);
});
