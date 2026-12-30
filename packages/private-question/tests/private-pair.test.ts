import test from "node:test";
import assert from "node:assert";
import type { Turn } from "../index.ts";
import { found } from "../../../tests/shared/found.ts";
import { aQuestion } from "./a-question.ts";
import { Network } from "./a-network.ts";
import { NAMES } from "./a-signature.ts";

const ANSWER = `It is probably harmless. ${"See a doctor if it spreads. ".repeat(40)}`;
const WRONG = ANSWER.replace("probably harmless", "certainly serious");

async function ticks(network: Network, count: number): Promise<void> {
  for (let at = 0; at < count; at += 1) await network.tick();
}

async function openWith(free: readonly string[]): Promise<Network> {
  const network = await Network.open(ANSWER);
  await makeFree(network, free);
  return network;
}

async function makeFree(network: Network, machines: readonly string[]): Promise<void> {
  for (const machine of machines) await network.follow(network.relay.ready(machine));
}

const done = (network: Network): string[] => network.orders.map((order) => order.do);
const markedIn = (network: Network): string[] => network.orders.flatMap((order) => (order.do === "mark-wrong" ? [order.mark.wrong.machine] : []));

test("two machines answer, the person reads it as it is written, and ends up with an answer both have signed", async () => {
  const network = await openWith(NAMES.slice(0, 2));
  await network.ask(aQuestion());
  await ticks(network, 1);
  assert.strictEqual(network.shown, ANSWER.slice(0, 254));
  await ticks(network, 40);

  assert.strictEqual(network.shown, ANSWER);
  assert.strictEqual(network.accepted?.verdict, "good");
  assert.deepStrictEqual(done(network), ["answer", "sign", "deliver"]);
});

test("whoever passes the answer on sees pieces of one size, as many for a short answer, and none of the words", async () => {
  const network = await openWith(NAMES.slice(0, 2));
  await network.ask(aQuestion());
  await ticks(network, 41);

  assert.deepStrictEqual([network.passedOn.length, [...new Set(network.passedOn.map(({ length }) => length))]], [80, [272]]);
  const seen = network.passedOn.map((piece) => Buffer.from(piece).toString("latin1")).join("");
  assert.deepStrictEqual([seen.includes("harmless"), network.shown.includes("harmless")], [false, true]);
});

test("when one machine changes a word, nothing after it is shown, a fresh pair answers, and that machine is marked", async () => {
  const network = await openWith([]);
  network.makeSay(found(NAMES[0]), WRONG);
  await makeFree(network, NAMES.slice(0, 2));
  await network.ask(aQuestion());
  await ticks(network, 40);
  assert.strictEqual(network.shown, "It is ");
  await ticks(network, 1);
  assert.deepStrictEqual(done(network), ["answer", "sign", "retest", "check-again"]);
  await makeFree(network, NAMES.slice(2, 4));
  await ticks(network, 41);

  assert.deepStrictEqual([network.shown, network.accepted?.verdict], [ANSWER, "good"]);
  assert.deepStrictEqual(markedIn(network), [NAMES[0]]);
});

test("a stalled machine is replaced, the other isn't asked to write again, and the words go on", async () => {
  const network = await openWith(NAMES.slice(0, 2));
  await network.ask(aQuestion());
  await ticks(network, 1);
  const slow = found(NAMES[0]);
  network.stall(slow);
  await ticks(network, 2);
  const before = network.shown;
  await network.follow(network.relay.late(found(network.orders.flatMap((order) => (order.do === "answer" ? [order.question] : []))[0]), slow));
  await makeFree(network, [found(NAMES[2])]);
  await ticks(network, 41);

  assert.deepStrictEqual([before, network.shown, network.accepted?.verdict], [ANSWER.slice(0, 254), ANSWER, "good"]);
  assert.deepStrictEqual(done(network), ["answer", "stop", "mark-late", "answer", "sign", "deliver"]);
});

test("a question with one free machine waits, is never sent to it alone, and is answered once a second is free", async () => {
  const network = await openWith([found(NAMES[0])]);
  await network.ask(aQuestion());
  await ticks(network, 3);
  assert.deepStrictEqual([network.writers, network.passedOn.length], [[], 0]);
  await makeFree(network, [found(NAMES[1])]);
  await ticks(network, 41);

  assert.deepStrictEqual([network.shown, network.accepted?.verdict], [ANSWER, "good"]);
});

test("every turn of a conversation is answered this way, each by a pair of its own", async () => {
  const network = await openWith(NAMES.slice(0, 6));
  const turns: Turn[] = [];
  for (const [at, text] of ["Is this rash serious?", "How long will it last?", "Thank you."].entries()) {
    turns.push({ from: "user", text });
    await network.ask(aQuestion({ conversation: { kind: "text", turns: [...turns] }, requestId: new Uint8Array(32).fill(at) }));
    await ticks(network, 41);
    assert.deepStrictEqual([network.shown, network.accepted?.verdict], [ANSWER, "good"], text);
    turns.push({ from: "model", text: network.shown });
  }

  const asked = network.orders.flatMap((order) => (order.do === "answer" ? [...order.machines] : []));
  assert.deepStrictEqual(asked.sort(), NAMES.slice(0, 6).sort());
});
