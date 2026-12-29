import assert from "node:assert/strict";
import { test } from "node:test";
import { aLockedQuestion, askersKey, LISTED } from "./a-listed-machine.ts";
import { ARoom } from "./a-room.ts";
import { answer } from "./a-stand-in.ts";

const KEY = askersKey("k");
const QUESTION = aLockedQuestion();
const DAY = 86_400;

test("a key can't be used for another question while it has one, and another key may ask the same question", async (t) => {
  const here = new ARoom(t);
  here.room.ask(KEY, QUESTION);
  here.room.ask(askersKey("x"), QUESTION);
  const reading = here.room.read(askersKey("x"), 0);
  here.pass(20);

  assert.equal((await reading).ahead, 1);
  assert.deepEqual([here.room.holds(KEY, QUESTION.fingerprint), here.room.holds(KEY, "another"), here.room.holds(askersKey("y"), QUESTION.fingerprint)], [true, false, false]);
  assert.throws(() => here.room.ask(KEY, aLockedQuestion("z")), { code: "asked" });
});

test("a waiting question locked again keeps its place in line, and its answer is read with the same key", async (t) => {
  const here = new ARoom(t);
  const [again, others] = [aLockedQuestion("n", LISTED.slice(2)), askersKey("o")];
  here.room.ask(KEY, QUESTION);
  here.room.ask(others, aLockedQuestion("o"));
  here.room.lockAgain(KEY, again);
  here.room.lockAgain(KEY, again);
  const ahead = [here.room.read(KEY, 0), here.room.read(others, 0)];
  here.pass(20);
  assert.deepEqual((await Promise.all(ahead)).map((reading) => reading.ahead), [0, 1]);

  here.join(4);
  const writers = await here.writersOf(again.fingerprint);
  here.room.lockAgain(KEY, again);
  await answer(writers, again.fingerprint, ["a", "a"]);

  assert.equal((await here.whole(KEY)).at(-1)?.tell, "answered");
});

test("nothing is left of the locks a question had before, so its answer isn't forgotten with them", async (t) => {
  const here = new ARoom(t);
  here.room.ask(KEY, QUESTION);
  here.room.lockAgain(KEY, aLockedQuestion("n"));
  here.pass(DAY - 1);
  const reading = here.room.read(KEY, 0);
  here.pass(20);

  assert.equal((await reading).ahead, 0);
  assert.equal(here.room.holds(KEY, aLockedQuestion("n").fingerprint), true);
});

test("a question can't be locked again once machines have it, for a machine that isn't listed, or with a key nobody asked with", async (t) => {
  const here = new ARoom(t);
  const strangers = [...LISTED.slice(0, 7), "ab".repeat(32)];
  here.room.ask(KEY, QUESTION);
  assert.throws(() => here.room.lockAgain(KEY, aLockedQuestion("s", strangers)), { code: "group" });
  assert.throws(() => here.room.lockAgain(askersKey("x"), QUESTION), { code: "box" });
  here.join(2);
  await here.writersOf(QUESTION.fingerprint);

  assert.throws(() => here.room.lockAgain(KEY, aLockedQuestion("n")), { code: "asked" });
  assert.equal(here.room.holds(KEY, QUESTION.fingerprint), true);
});

test("a question locked for a machine that isn't listed is refused, and too small a group is told", async (t) => {
  const { room } = new ARoom(t);
  const strangers = [...LISTED.slice(0, 7), "ab".repeat(32)];
  room.ask(KEY, aLockedQuestion("s", LISTED.slice(0, 7)));

  assert.throws(() => room.ask(askersKey("x"), aLockedQuestion("t", strangers)), { code: "group" });
  assert.deepEqual((await room.read(KEY, 0)).told, [{ tell: "no-answer", why: "bad-group" }]);
});

test("a question nobody came back for in a day is forgotten, and one that is read is kept", async (t) => {
  const here = new ARoom(t);
  here.room.ask(KEY, QUESTION);
  here.room.ask(askersKey("r"), aLockedQuestion("r"));
  here.pass(DAY - 1);
  const reading = here.room.read(askersKey("r"), 0);
  here.pass(20);

  assert.equal((await reading).ahead, 0);
  await assert.rejects(here.told(KEY), { code: "box" });
});

test("an answer is kept for a day after it ended", async (t) => {
  const here = new ARoom(t);
  here.room.ask(KEY, aLockedQuestion("s", LISTED.slice(0, 7)));
  here.pass(DAY);
  const kept = await here.told(KEY);
  here.pass(1);

  assert.equal(kept.length, 1);
  await assert.rejects(here.told(KEY), { code: "box" });
});

test("a full server lets go of finished answers first, and refuses a question when none is left", async (t) => {
  const here = new ARoom(t, { mostBytes: 1_500 }).join(4);
  here.room.ask(KEY, QUESTION);
  await answer(await here.writersOf(QUESTION.fingerprint), QUESTION.fingerprint, ["a", "a"]);
  await here.whole(KEY);
  const next = aLockedQuestion("n");
  here.room.ask(askersKey("n"), next);
  for (const machine of here.machines) machine.say();
  const [one] = await here.writersOf(next.fingerprint);
  await one?.write(next.fingerprint, 6);
  await new Promise(setImmediate);

  await assert.rejects(here.told(KEY), { code: "box" });
  assert.throws(() => here.room.ask(askersKey("x"), aLockedQuestion("x")), { code: "full" });
  assert.equal((await here.told(askersKey("n"))).length, 7);
});
