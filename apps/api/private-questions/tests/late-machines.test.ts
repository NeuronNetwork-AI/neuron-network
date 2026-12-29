import assert from "node:assert/strict";
import { test } from "node:test";
import { found } from "../../../../tests/shared/found.ts";
import { aLockedQuestion, ARoom, askersKey, joinFor, LISTED, NONCE, PIECE, START_MS, until } from "./a-room.ts";

const KEY = askersKey("k");
const QUESTION = aLockedQuestion();
const ID = QUESTION.fingerprint;
const started = { tell: "started", question: ID, nonce: NONCE } as const;
const piece = { tell: "piece", question: ID, piece: PIECE } as const;

async function asked(here: ARoom) {
  here.room.ask(KEY, QUESTION);
  const [one, other] = await here.writersOf(ID);
  return { one: found(one), other: found(other) };
}

test("a machine that goes quiet is replaced after 10 seconds, and can join again a minute later", async (t) => {
  const here = new ARoom(t).join(8);
  const { one, other } = await asked(here);
  one.say(started, piece);
  other.say(started, piece);
  await new Promise(setImmediate);
  here.pass(9);
  one.say(piece);
  await new Promise(setImmediate);
  here.pass(2);
  await here.writersOf(ID, 3);

  assert.deepEqual((await here.told(KEY)).at(-1), { tell: "left", machine: other.machine });
  assert.throws(() => here.room.join(joinFor(other.machine)), { code: "resting" });
  here.pass(60);
  assert.equal(here.room.join(joinFor(other.machine)).length, 43);
});

test("a machine that never starts is replaced after 30 seconds", async (t) => {
  const here = new ARoom(t).join(8);
  const { one, other } = await asked(here);
  here.pass(29);
  const before = here.room.machines;
  here.pass(2);
  await here.writersOf(ID, 4);

  assert.deepEqual([before, here.room.machines], [8, 6]);
  const left = (await here.told(KEY)).map((told) => (told.tell === "left" ? told.machine : told.tell));
  assert.deepEqual(left.sort(), [one.machine, other.machine].sort());
});

for (const [named, tells] of [
  ["a piece before it started", [piece]],
  ["an end before it started", [{ tell: "written", question: ID }]],
  ["two starts", [started, started]],
  ["a signature before it was asked", [started, { tell: "signed", question: ID, attempt: 0, statement: { question: NONCE, answer: NONCE, rest: NONCE }, signature: "" }]],
  ["no signature before it was asked", [started, { tell: "not-signed", question: ID }]],
] as const) {
  test(`a machine that sends ${named} is replaced`, async (t) => {
    const here = new ARoom(t).join(8);
    const { one } = await asked(here);
    one.say(...tells);
    await here.writersOf(ID, 3);

    assert.deepEqual((await here.told(KEY)).at(-1), { tell: "left", machine: one.machine });
  });
}

test("what a machine says about a question that isn't its own changes nothing", async (t) => {
  const here = new ARoom(t).join(8);
  const { one, other } = await asked(here);
  const stranger = found(here.machines.find((machine) => machine !== one && machine !== other));
  stranger.say(started, piece, { tell: "written", question: ID });
  one.say(started);
  await new Promise(setImmediate);

  assert.deepEqual(await here.told(KEY), [{ tell: "started", machine: one.machine, nonce: NONCE }]);
  assert.equal(here.room.machines, 8);
});

test("a machine that never stops writing is cut off", async (t) => {
  const here = new ARoom(t).join(2);
  const { one } = await asked(here);
  one.say(started, ...Array.from({ length: 40_000 }, () => piece));
  await new Promise((done) => setImmediate(() => setImmediate(done)));

  assert.equal(here.room.machines, 1);
});

test("a machine nothing is heard from for a minute has left", (t) => {
  const here = new ARoom(t).join(8);
  here.pass(61);

  assert.equal(here.room.machines, 0);
});

test("only a listed machine joins, with its own signature, for this site, now, and once", (t) => {
  const here = new ARoom(t);
  const [machine = "", other = ""] = LISTED;
  const now = START_MS / 1000;
  const refused = (join: Parameters<typeof here.room.join>[0], code: string) => assert.throws(() => here.room.join(join), { code });

  refused({ ...joinFor(machine), machine: "ab".repeat(32) }, "not-listed");
  refused(joinFor(machine, { signer: other }), "not-signed");
  refused(joinFor(machine, { site: "https://another.test" }), "not-signed");
  refused(joinFor(machine, { at: now - 61 }), "not-signed");
  refused(joinFor(machine, { at: now + 61 }), "not-signed");
  assert.equal(here.room.join(joinFor(machine)).length, 43);
  refused(joinFor(machine), "not-signed");
});

test("a machine that joins again gives up its old pass and its question", async (t) => {
  const here = new ARoom(t).join(8);
  const { one } = await asked(here);
  here.pass(1);
  here.room.join(joinFor(one.machine));
  one.say(started);
  await new Promise(setImmediate);

  assert.equal(one.refused, "pass");
  assert.deepEqual(await here.told(KEY), [{ tell: "left", machine: one.machine }]);
  assert.equal(here.room.machines, 8);
});

test("a machine whose answer differed can't join until it is tested", async (t) => {
  const here = new ARoom(t).join(8);
  const { one, other } = await asked(here);
  await one.write(ID);
  await other.write(ID);
  await one.sign("a");
  await other.sign("b");
  await here.writersOf(ID, 4);
  here.pass(61);

  for (const { machine } of [one, other]) assert.throws(() => here.room.join(joinFor(machine)), { code: "needs-a-test" });
});

test("a machine that wrote and then won't sign is replaced", async (t) => {
  const here = new ARoom(t).join(8);
  const { one, other } = await asked(here);
  await one.write(ID);
  await other.write(ID);
  await until(() => one.ordersTo("sign").length === 1);
  one.say({ tell: "refused", question: ID });
  await here.writersOf(ID, 3);

  assert.deepEqual((await here.told(KEY)).at(-1), { tell: "left", machine: one.machine });
});

test("a machine that wrote and never signs is replaced after 10 seconds", async (t) => {
  const here = new ARoom(t).join(8);
  const { one, other } = await asked(here);
  await one.write(ID);
  await other.write(ID);
  await until(() => other.ordersTo("sign").length === 1);
  here.pass(11);

  assert.equal(here.room.machines, 6);
});

test("a machine that takes its turns stays, however long it has nothing to do", async (t) => {
  const here = new ARoom(t).join(1);
  for (let half = 0; half < 4; half += 1) {
    here.pass(30);
    await new Promise(setImmediate);
    here.machines[0]?.say();
  }

  assert.equal(here.room.machines, 1);
});

test("a machine that can't read a question its partner wrote gets no new one while it rests", async (t) => {
  const here = new ARoom(t).join(2);
  const { one, other } = await asked(here);
  here.room.ask(askersKey("n"), aLockedQuestion("n"));
  await one.write(ID);
  await new Promise(setImmediate);
  other.say({ tell: "refused", question: ID });
  const reading = here.room.read(askersKey("n"), 0);
  await new Promise(setImmediate);
  here.pass(20);

  assert.equal((await reading).ahead, 1);
});

test("a machine that refuses a question it was never given keeps the one it has", async (t) => {
  const here = new ARoom(t).join(8);
  const { one } = await asked(here);
  one.say(started, { tell: "refused", question: aLockedQuestion("n").fingerprint });
  await new Promise(setImmediate);

  assert.deepEqual(await here.told(KEY), [{ tell: "started", machine: one.machine, nonce: NONCE }]);
});
