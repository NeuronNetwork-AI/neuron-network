import assert from "node:assert/strict";
import { test } from "node:test";
import { evidenceOf } from "../marks.ts";
import { aLockedQuestion, askersKey, LISTED, NONCE, PIECE } from "./a-listed-machine.ts";
import { ARoom } from "./a-room.ts";
import { answer, until } from "./a-stand-in.ts";

const KEY = askersKey("k");
const QUESTION = aLockedQuestion();
const ID = QUESTION.fingerprint;

const kinds = (told: readonly { tell: string }[]): string[] => told.map(({ tell }) => tell);

test("two machines answer a question, and its asker reads both answers with both signatures", async (t) => {
  const here = new ARoom(t).join(8);
  here.room.ask(KEY, QUESTION);
  const writers = await here.writersOf(ID);
  await answer(writers, ID, ["a", "a"]);

  const told = await here.whole(KEY);
  const [one = "", other = ""] = writers.map(({ machine }) => machine);

  assert.deepEqual(told.slice(0, 4), [
    { tell: "started", machine: one, nonce: NONCE },
    { tell: "piece", machine: one, piece: PIECE },
    { tell: "started", machine: other, nonce: NONCE },
    { tell: "piece", machine: other, piece: PIECE },
  ]);
  const answered = told[4];
  assert.ok(answered?.tell === "answered");
  assert.deepEqual([answered.at, answered.signatures.map(({ machine }) => machine).sort()], [1_800_000_000, [one, other].sort()]);
});

test("a read that is up to date waits for the next piece, and an idle machine for its next question", async (t) => {
  const here = new ARoom(t).join(8);
  here.room.ask(KEY, QUESTION);
  const [one, other] = await here.writersOf(ID);
  const reading = here.told(KEY);
  await one?.write(ID);

  assert.deepEqual(kinds(await reading), ["started", "piece"]);
  assert.deepEqual([one?.orders.length, other?.orders.length], [1, 1]);
});

test("a read with nothing new ends after 20 seconds, and says how many are ahead", async (t) => {
  const here = new ARoom(t).join(1);
  here.room.ask(askersKey("a"), aLockedQuestion("a"));
  here.room.ask(KEY, QUESTION);
  const reading = here.room.read(KEY, 0);
  here.pass(20);

  assert.deepEqual(await reading, { told: [], next: 0, ended: false, ahead: 1 });
});

test("a turn sent again counts once and gets the same orders", async (t) => {
  const here = new ARoom(t).join(8);
  here.room.ask(KEY, QUESTION);
  const [one] = await here.writersOf(ID);
  one?.sayAgain();
  await until(() => one?.orders.length === 2);
  await one?.write(ID);
  one?.sayAgain({ tell: "started", question: ID, nonce: NONCE });
  await new Promise(setImmediate);

  assert.deepEqual(one?.ordersTo("answer"), [ID, ID]);
  assert.deepEqual(kinds(await here.told(KEY)), ["started", "piece"]);
});

test("two answers that differ are written again by two others, and the wrong machine's proof is kept", async (t) => {
  const here = new ARoom(t).join(8);
  here.room.ask(KEY, QUESTION);
  const first = await here.writersOf(ID);
  await answer(first, ID, ["a", "b"]);
  const all = await here.writersOf(ID, 4);
  const fresh = all.filter((machine) => !first.includes(machine));
  await answer(fresh, ID, ["a", "a"]);
  const told = await here.whole(KEY);

  const [mark] = here.wrong.map(evidenceOf);
  const letters = (letter: string) => Buffer.alloc(32, letter).toString("base64");
  assert.deepEqual([here.wrong.length, mark?.wrong.machine, mark?.wrong.statement], [1, first[1]?.machine, { question: letters("q"), answer: letters("b"), rest: letters("r") }]);
  assert.deepEqual(mark?.agreed.map(({ machine }) => machine).sort(), fresh.map(({ machine }) => machine).sort());
  assert.deepEqual(kinds(told), ["started", "piece", "started", "piece", "checked-again", "started", "piece", "started", "piece", "answered"]);
  assert.equal(here.room.machines, 6);
});

test("a question both machines can't read ends without an answer", async (t) => {
  const here = new ARoom(t).join(8);
  here.room.ask(KEY, QUESTION);
  const writers = await here.writersOf(ID);
  for (const machine of writers) machine.say({ tell: "refused", question: ID });

  assert.deepEqual(await here.whole(KEY), [{ tell: "no-answer", why: "unreadable" }]);
  assert.equal(here.room.machines, 8);
});

test("a stopped question frees its machines for the next one, and nothing of it is kept", async (t) => {
  const pair = LISTED.slice(0, 8);
  const here = new ARoom(t).join(2);
  here.room.ask(KEY, QUESTION);
  const next = aLockedQuestion("n", pair);
  await here.writersOf(ID);
  here.room.ask(askersKey("n"), next);
  for (const machine of here.machines) machine.say({ tell: "started", question: ID, nonce: NONCE });
  here.room.stop(KEY);
  for (const machine of here.machines) machine.say();
  await here.writersOf(next.fingerprint);

  assert.deepEqual(here.machines.map(({ orders }) => orders.map((order) => order.do)), [["answer", "stop", "answer"], ["answer", "stop", "answer"]]);
  await assert.rejects(here.told(KEY), { code: "box" });
});

test("a machine that has written takes the next question before it signs", async (t) => {
  const here = new ARoom(t).join(2);
  const next = aLockedQuestion("n");
  here.room.ask(KEY, QUESTION);
  here.room.ask(askersKey("n"), next);
  for (const machine of await here.writersOf(ID)) await machine.write(ID);
  for (const machine of here.machines) machine.say();
  await here.writersOf(next.fingerprint);

  assert.deepEqual(kinds(await here.told(KEY)), ["started", "piece", "started", "piece"]);
});

test("a long answer is read in parts, and has ended only when the last part is read", async (t) => {
  const here = new ARoom(t).join(8);
  here.room.ask(KEY, QUESTION);
  const [one, other] = await here.writersOf(ID);
  await one?.write(ID, 150);
  await other?.write(ID, 150);
  await one?.sign("a");
  await other?.sign("a");
  await here.whole(KEY);
  const parts = [await here.room.read(KEY, 0), await here.room.read(KEY, 200), await here.room.read(KEY, 303)];

  assert.deepEqual(parts.map(({ told, next, ended }) => [told.length, next, ended]), [[200, 200, false], [103, 303, true], [0, 303, true]]);
});
