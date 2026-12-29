import test from "node:test";
import assert from "node:assert";
import { found } from "../../../tests/shared/found.ts";
import { streamKeyOf } from "../answer-pieces.ts";
import type { Bytes } from "../bytes.ts";
import { sealBytes } from "../cipher.ts";
import { textBytes } from "../bytes.ts";
import { AnswerReader, AnswerStream } from "../index.ts";
import type { Closing } from "../index.ts";
import type { Asked } from "./a-question.ts";
import { ask, openAs, refusedAs } from "./a-question.ts";

const asked = await ask();
const CLOSING: Closing = { ending: "finished", work: new Uint8Array(32).fill(5) };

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
  stream.finish(CLOSING);
  return { stream, pieces: await remaining(stream) };
}

const readerOf = ({ nonce }: AnswerStream) => AnswerReader.open(found(asked.answerKeys.get("machine-0")), nonce);

async function readAll(reader: AnswerReader, pieces: readonly Bytes[]): Promise<string> {
  let text = "";
  for (const piece of pieces) text += new TextDecoder().decode(await reader.read(piece));
  return text;
}

test("the device reads what a machine wrote, as it writes it, and then how it ended", async () => {
  const stream = await streamFrom(asked, 0);
  const reader = await readerOf(stream);
  stream.write(textBytes("It is "));
  assert.deepStrictEqual(await reader.read(found(await stream.next())), textBytes("It is "));
  assert.deepStrictEqual(await reader.read(found(await stream.next())), new Uint8Array(0));
  stream.write(textBytes("not."));
  stream.finish(CLOSING);
  assert.deepStrictEqual(await reader.read(found(await stream.next())), textBytes("not."));
  assert.strictEqual(reader.closing, null);
  await reader.read(found(await stream.next()));
  assert.deepStrictEqual(reader.closing, { ending: "finished", work: new Uint8Array(32).fill(5) });
});

test("answers of different lengths look the same: equal pieces, and as many of them", async () => {
  const lengths = new Map([[0, 40], [3, 40], [9_906, 40], [9_907, 160], [40_387, 640], [162_307, 2560], [649_987, 5120]]);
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
  await readAll(reader, pieces.slice(0, 3));
  assert.strictEqual(reader.closing, null);
  await readAll(reader, pieces.slice(3, 4));
  assert.deepStrictEqual(reader.closing, CLOSING);
});

test("pieces dropped, repeated or changed on the way are refused", async () => {
  const { stream, pieces } = await answerOf("a".repeat(600));
  const [first, second] = [found(pieces[0]), found(pieces[1])];
  await assert.rejects(async () => (await readerOf(stream)).read(second), refusedAs("damaged"));
  await assert.rejects(async () => readAll(await readerOf(stream), [first, first]), refusedAs("damaged"));
  await assert.rejects(async () => (await readerOf(stream)).read(first.with(20, found(first[20]) ^ 1)), refusedAs("damaged"));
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
  stream.finish(CLOSING);
  assert.throws(() => stream.write(textBytes("more")), /already finished/);
});

test("pieces that arrive together are read in order, and one that is refused doesn't spoil the rest", async () => {
  const { stream, pieces } = await answerOf("a".repeat(600));
  const reader = await readerOf(stream);
  const [first, second, third] = [found(pieces[0]), found(pieces[1]), found(pieces[2])];

  const read = await Promise.allSettled([reader.read(first), reader.read(third), reader.read(second), reader.read(third)]);

  assert.deepStrictEqual(read.map((one) => (one.status === "fulfilled" ? one.value.length : "refused")), [254, "refused", 254, 92]);
  assert.strictEqual(reader.closing, null);
});

test("nothing can follow the end of an answer, and an end without its 32 bytes is refused", async () => {
  const { nonce } = await streamFrom(asked, 0);
  const key = await streamKeyOf(found(asked.answerKeys.get("machine-0")), nonce);
  const sealed = (count: number, ...start: number[]) => sealBytes(key, count, new Uint8Array(256).with(0, start[0] ?? 0).with(1, start[1] ?? 0));
  const open = () => AnswerReader.open(found(asked.answerKeys.get("machine-0")), nonce);

  const ended = await open();
  await ended.read(await sealed(0, 2, 32));
  await assert.rejects(async () => ended.read(await sealed(1, 0, 3)), refusedAs("damaged"));
  await assert.rejects(async () => (await open()).read(await sealed(0, 2, 31)), refusedAs("damaged"));
  await assert.rejects(async () => (await open()).read(await sealed(0, 9, 32)), refusedAs("damaged"));
});
