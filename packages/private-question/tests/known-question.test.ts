import assert from "node:assert/strict";
import { test } from "node:test";
import { fromHex, textBytes, toBase64 } from "../bytes.ts";
import { AnswerStream, makeMachineKeys, openQuestion } from "../index.ts";
import { askProgram } from "../known/ask-program.ts";
import { readKnown, writeKnown } from "../known/index.ts";
import type { News, Work } from "../machine-link/program.ts";
import { aQuestion } from "./a-question.ts";
import { anAnswer } from "./a-receipt.ts";

const LINE =
  '{"question":{"model":"abababababababababababababababababababababababababababababababab","conversation":{"kind":"tokens","tokens":[1,2]},"sampling":{"temp":0,"minP":0,"repeat":1,"repeatWindow":0},"longestAnswer":5,"seed":"18446744073709551615","salt":"BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=","requestId":"CQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQk="},"answer":{"words":"aGk=","ending":"longest","work":"AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8="}}';
const known = {
  question: aQuestion({ conversation: { kind: "tokens", tokens: [1, 2] }, sampling: { temp: 0, minP: 0, repeat: 1, repeatWindow: 0 }, longestAnswer: 5 }),
  answer: { words: textBytes("hi"), ending: "longest" as const, work: fromHex("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f") },
};

test("a known question and its answer are one line of text, and come back the same", () => {
  assert.equal(writeKnown(known), LINE);
  assert.deepEqual(readKnown(LINE), known);
});

test("a line that isn't a known question is refused", () => {
  for (const line of ["", "{}", LINE.replace('"longest"', '"later"'), LINE.replace("AAECAwQ", "AwQ"), LINE.replace('"tokens":[1,2]', '"tokens":[]')]) assert.throws(() => readKnown(line));
});

async function aProgram(play: (locked: string, tell: (news: News) => void) => Promise<void>, left = new Promise<never>(() => undefined)) {
  const { keys, publicKey } = await makeMachineKeys();
  let tell: (news: News) => void = () => undefined;
  const program = {
    listed: { machine: "a".repeat(64), lockKey: toBase64(publicKey), model: "" },
    left,
    listen: (onNews: (news: News) => void) => void (tell = onNews),
    send: (work: Work) => void (work.do === "answer" && play(work.locked, (news) => tell(news))),
  };
  return { program, keys };
}

test("the answer a program gives to a question is the known one", async () => {
  const answer = anAnswer();
  const { program, keys } = await aProgram(async (locked, tell) => {
    const { answerKey } = await openQuestion(JSON.parse(locked), "a".repeat(64), keys);
    const stream = await AnswerStream.open(answerKey);
    stream.write(answer.words);
    stream.finish({ ending: answer.ending, work: answer.work });
    tell({ tell: "started", question: "known", nonce: toBase64(stream.nonce) });
    for (let piece = await stream.next(); piece !== null; piece = await stream.next()) tell({ tell: "piece", question: "known", piece: toBase64(piece) });
    tell({ tell: "written", question: "known" });
  });

  assert.deepEqual(await askProgram(program, aQuestion()), { question: aQuestion(), answer });
});

test("a program that refuses, says nothing or ends gives no known answer", async () => {
  const refusing = await aProgram(async (_, tell) => tell({ tell: "refused", question: "known" }));
  const silent = await aProgram(async (_, tell) => tell({ tell: "written", question: "known" }));
  const ended = await aProgram(async () => undefined, Promise.resolve() as Promise<never>);

  await assert.rejects(askProgram(refusing.program, aQuestion()), /can't answer this question/);
  await assert.rejects(askProgram(silent.program, aQuestion()), /never started/);
  await assert.rejects(askProgram(ended.program, aQuestion()), /ended before/);
});
