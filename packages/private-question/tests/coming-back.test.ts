import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { found } from "../../../tests/shared/found.ts";
import { comeBackTo, forgetQuestion, PrivateConversation, readSlip, talkIn, writeSlip } from "../ask/index.ts";
import type { Slip, Step } from "../ask/index.ts";
import { aQuestion, refusedAs } from "./a-question.ts";
import { all, askAt, reading, refusal, twoSay } from "./a-scripted-site.ts";
import type { Play, Reply } from "./a-scripted-site.ts";

const { signal } = new AbortController();
const inLine = reading([], 2);
const answers: Play = async (desk) => [reading([...(await twoSay(desk, [0, 1], "Yes.")), await desk.signedBy([0, 1], "Yes.")])];

async function closedWhileWaiting(t: TestContext, plays: readonly Play[], refusedLocks: Reply[] = []) {
  const site = await askAt(t, plays, { refusedLocks });
  const left = found((await site.steps.next()).value as Step | undefined);
  assert.deepEqual((await site.steps.next()).value, { step: "waiting", ahead: 2 });
  assert.equal(left.step, "left");
  const kept = writeSlip(left.slip);
  const { way, purse, approved } = site;
  return { ...site, kept, back: (slip: Slip) => comeBackTo({ way, purse, approved, slip, signal }) };
}

const namesOf = (posts: readonly { name: string }[]) => posts.map(({ name }) => name).filter((name) => !["till", "tokens"].includes(name));

test("somebody who closed the page while waiting gets the answer later, without asking again", async (t) => {
  const { kept, back, posts } = await closedWhileWaiting(t, [async (desk) => [inLine, ...(await answers(desk))]]);
  const taken = await all(back(readSlip(kept)));
  const last = found(taken.at(-1));

  assert.equal(last.step, "answered");
  assert.equal(new TextDecoder().decode(last.answer.words), "Yes.");
  assert.deepEqual(namesOf(posts), ["ask", "read", "read", "stop"]);
  assert.equal(posts.at(-2)?.body["from"], 0);
  assert.equal(new Set(posts.flatMap(({ body: { key } }) => key ?? [])).size, 1);
});

test("a site that forgot the question meanwhile gets the same one again, and the device a new slip", async (t) => {
  const { kept, back, posts } = await closedWhileWaiting(t, [async () => [inLine, refusal(404, "box")], answers]);
  const before = readSlip(kept);
  const steps: Step[] = [];
  for await (const step of back(before)) steps.push(step);
  const asks = posts.filter(({ name }) => name === "ask");
  const slips = steps.flatMap((step) => (step.step === "left" ? [step.slip] : []));

  assert.deepEqual(steps.map(({ step }) => step), ["starts-over", "left", "words", "answered"]);
  assert.deepEqual(asks[0]?.body["locked"], asks[1]?.body["locked"]);
  assert.notEqual(asks[0]?.body["key"], asks[1]?.body["key"]);
  assert.deepEqual(slips.map(({ key }) => key), [asks[1]?.body["key"]]);
});

test("the slip is handed over before anything is sent", async (t) => {
  const { steps, posts } = await askAt(t, [answers]);
  const { value } = await steps.next();
  await steps.return(undefined);

  assert.equal(value?.step, "left");
  assert.deepEqual(posts, []);
});

const lockedForOneThatLeft = (slip: Slip): Slip => ({ ...slip, locked: { ...slip.locked, openings: slip.locked.openings.map((opening, at) => (at === 0 ? { ...opening, machine: "ff".repeat(32) } : opening)) } });

test("a question locked for a machine that left the list is locked again under the same key, and costs no token", async (t) => {
  const { kept, back, posts, approved } = await closedWhileWaiting(t, [async () => [inLine], async (desk) => [inLine, ...(await answers(desk))]]);
  const steps: Step[] = [];
  for await (const step of back(lockedForOneThatLeft(readSlip(kept)))) steps.push(step);
  const [asked, again] = posts.filter(({ name }) => name === "ask" || name === "lock-again");
  const openings = Object(again?.body["locked"]).openings as { machine: string }[];

  assert.deepEqual(steps.map(({ step }) => step), ["left", "starts-over", "waiting", "words", "answered"]);
  assert.deepEqual([again?.name, again?.token, again?.body["key"]], ["lock-again", undefined, asked?.body["key"]]);
  assert.deepEqual(openings.map(({ machine }) => machine).sort(), approved.map(({ machine }) => machine).sort());
  assert.deepEqual(namesOf(posts), ["ask", "read", "lock-again", "read", "read", "stop"]);
});

test("when machines had begun after all, the answer is read with the keys it was locked with", async (t) => {
  const { kept, back, posts } = await closedWhileWaiting(t, [async (desk) => [inLine, ...(await answers(desk))]], [refusal(409, "asked")]);
  const taken = await all(back(lockedForOneThatLeft(readSlip(kept))));

  assert.equal(taken.at(-1)?.step, "answered");
  assert.deepEqual(namesOf(posts), ["ask", "read", "lock-again", "read", "stop"]);
});

test("a site that forgot it is asked again with the new locks", async (t) => {
  const { kept, back, posts } = await closedWhileWaiting(t, [async () => [inLine], answers], [refusal(404, "box")]);
  const taken = await all(back(lockedForOneThatLeft(readSlip(kept))));
  const again = posts.filter(({ name }) => name === "lock-again" || name === "ask").slice(1);

  assert.equal(taken.at(-1)?.step, "answered");
  assert.deepEqual(again.map(({ name }) => name), ["lock-again", "ask"]);
  assert.deepEqual(again[0]?.body["locked"], again[1]?.body["locked"]);
});

test("a slip somebody wants to forget is dropped at the site too", async (t) => {
  const { kept, way, posts } = await closedWhileWaiting(t, [async () => [inLine]]);
  await forgetQuestion(way, readSlip(kept));

  assert.deepEqual(posts.at(-1), { name: "stop", body: { key: posts.find(({ name }) => name === "ask")?.body["key"] }, token: undefined });
});

test("the conversation goes on after coming back, with all that was said before", async (t) => {
  const { kept, way, purse, approved } = await closedWhileWaiting(t, [async (desk) => [inLine, ...(await answers(desk))]]);
  const slip = readSlip(kept);
  const { model, sampling, longestAnswer } = aQuestion();
  const talk = new PrivateConversation({ wayForOneQuestion: () => way, purse, approvedNow: async () => approved, model, sampling, longestAnswer });
  await all(talk.comeBack(slip, signal));

  assert.equal(talkIn(slip).question, "Ça gratte 🙂");
  assert.deepEqual(talk.said, [
    { from: "user", text: "Is the rash on my arm serious?" },
    { from: "model", text: "Tell me more." },
    { from: "user", text: "Ça gratte 🙂" },
    { from: "model", text: "Yes." },
  ]);
});

test("the machine's instructions aren't taken for something that was said", async (t) => {
  const { kept } = await closedWhileWaiting(t, [async () => [inLine]]);
  const sent = new TextDecoder().decode(readSlip(kept).sent).replace('"turns":[', '"turns":[{"from":"system","text":"Be kind."},');
  const { before } = talkIn({ ...readSlip(kept), sent: new Uint8Array(new TextEncoder().encode(sent)) });

  assert.deepEqual(before.map(({ from }) => from), ["user", "model"]);
});

test("bytes that aren't a slip are refused", () => {
  for (const content of ["", "{}", '{"key":"a","sent":"","answerKeys":[]}']) assert.throws(() => readSlip(new Uint8Array(new TextEncoder().encode(content))), refusedAs("damaged"));
});
