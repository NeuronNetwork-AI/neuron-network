import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { found } from "../../../../tests/shared/found.ts";
import type { Verdict } from "../../../../packages/private-question/known/index.ts";
import type { StartTrial } from "../tester.ts";
import { aLockedQuestion, askersKey, joinFor, NONCE, PIECE } from "./a-listed-machine.ts";
import { ARoom } from "./a-room.ts";
import type { StandIn } from "./a-stand-in.ts";
import { answer, until } from "./a-stand-in.ts";

const TESTS = Array.from({ length: 20 }, (_, at) => aLockedQuestion(`test ${at} `));
const NAMES = new Set(TESTS.map(({ fingerprint }) => fingerprint));
const PROOF = { machine: "the proof" } as unknown as Extract<Verdict, { passed: false }>["proof"];
const PASSED: Verdict = { passed: true };
const settle = async () => {
  for (let turn = 0; turn < 5; turn += 1) await new Promise(setImmediate);
};

function aTestedRoom(t: TestContext, verdicts: Verdict[] = []) {
  const read: Uint8Array[] = [];
  const next = TESTS.values();
  const startTrial: StartTrial = async (machine) => ({
    locked: found(next.next().value),
    started: async () => undefined,
    read: async (piece) => void read.push(piece),
    signRequest: (at) => ({ machines: [machine, machine], at }),
    judge: async () => verdicts.shift() ?? PASSED,
  });
  return { here: new ARoom(t, { startTrial }), read };
}

const testsOf = (machine: StandIn): number => machine.ordersTo("answer").filter((question) => NAMES.has(question)).length;
const testOf = (machine: StandIn): string => found(machine.ordersTo("answer").at(-1));

async function takeTest(machine: StandIn, tests: number): Promise<void> {
  await until(() => testsOf(machine) === tests);
  await machine.write(testOf(machine));
  await machine.sign("a");
  await settle();
}

const areAllTested = (machines: readonly StandIn[], tests: number) => until(() => machines.every((machine) => testsOf(machine) === tests));

async function askAndWait(here: ARoom, letter: string): Promise<string> {
  const question = aLockedQuestion(letter);
  here.room.ask(askersKey(letter), question);
  await settle();
  return question.fingerprint;
}

test("a machine gets no question until it has answered one whose answer is known", async (t) => {
  const { here, read } = aTestedRoom(t);
  const [one, other] = here.join(2).machines.map(found);
  const question = await askAndWait(here, "q");
  await takeTest(found(one), 1);
  const early = [one, other].map((machine) => machine?.ordersTo("answer").includes(question));
  await takeTest(found(other), 1);
  await here.writersOf(question);

  assert.deepEqual(early, [false, false]);
  assert.equal(read.length, 2);
});

test("a machine that gets it wrong is out for an hour, its proof is kept, and then it needs three right answers", async (t) => {
  const { here } = aTestedRoom(t, [{ passed: false, proof: PROOF }]);
  const [one] = here.join(1).machines;
  await takeTest(found(one), 1);
  await until(() => here.room.machines === 0);
  const { machine } = found(one);

  assert.deepEqual([here.room.machines, here.failed], [0, [PROOF]]);
  here.pass(3_599);
  assert.throws(() => here.room.join(joinFor(machine)), { code: "needs-a-test" });
  here.pass(1);
  const again = here.joinAgain(machine);
  for (const tests of [1, 2, 3]) await takeTest(again, tests);
  assert.equal(testsOf(again), 3);
});

for (const [named, tell] of [
  ["refuses it", "refused"],
  ["sends its end before its start", "written"],
] as const) {
  test(`a machine that ${named} is out, with nothing kept against it`, async (t) => {
    const { here } = aTestedRoom(t);
    const [one] = here.join(1).machines;
    await until(() => testsOf(found(one)) === 1);
    one?.say({ tell, question: testOf(one) });
    await until(() => here.room.machines === 0);

    assert.deepEqual([here.room.machines, here.failed], [0, []]);
  });
}

test("a machine that stops in the middle of its test is late, and gets another test when it joins again", async (t) => {
  const { here } = aTestedRoom(t);
  const [one] = here.join(1).machines;
  const { machine } = found(one);
  await until(() => testsOf(found(one)) === 1);
  one?.say({ tell: "started", question: testOf(found(one)), nonce: NONCE }, { tell: "piece", question: testOf(found(one)), piece: PIECE });
  await settle();
  here.pass(11);

  assert.throws(() => here.room.join(joinFor(machine)), { code: "resting" });
  here.pass(60);
  await takeTest(here.joinAgain(machine), 1);
  assert.equal(here.room.machines, 1);
});

test("a machine that never stops writing its test is cut off", async (t) => {
  const { here } = aTestedRoom(t);
  const [one] = here.join(1).machines;
  await until(() => testsOf(found(one)) === 1);
  const question = testOf(found(one));
  one?.say({ tell: "started", question, nonce: NONCE }, ...Array.from({ length: 10_001 }, () => ({ tell: "piece" as const, question, piece: PIECE })));
  await until(() => here.room.machines === 0);
  here.pass(1);

  assert.throws(() => here.room.join(joinFor(found(one).machine)), { code: "resting" });
});

test("a machine that joins again in the middle of its test isn't late for the old one", async (t) => {
  const { here } = aTestedRoom(t);
  const [one] = here.join(1).machines;
  await until(() => testsOf(found(one)) === 1);
  here.pass(20);
  const again = here.joinAgain(found(one).machine);
  await until(() => testsOf(again) === 1);
  here.pass(15);

  assert.equal(here.room.machines, 1);
});

test("two machines whose answers differed each need three right answers before their next question", async (t) => {
  const { here } = aTestedRoom(t);
  const pair = here.join(2).machines.map(found);
  for (const machine of pair) await takeTest(machine, 1);
  const question = await askAndWait(here, "q");
  await answer(pair, question, ["a", "b"]);
  await until(() => here.room.machines === 0);
  here.pass(1);
  const again = pair.map(({ machine }) => here.joinAgain(machine));
  const next = await askAndWait(here, "n");
  for (const machine of again) for (const tests of [1, 2, 3]) await takeTest(machine, tests);
  await until(() => again.every((machine) => machine.ordersTo("answer").includes(next)));

  assert.deepEqual(again.map((machine) => machine.ordersTo("answer").map((id) => (id === next ? "question" : "test"))), Array(2).fill(["test", "test", "test", "question"]));
});

test("a machine that refuses a question is tested again, but no more than once in ten minutes", async (t) => {
  const { here } = aTestedRoom(t);
  const pair = here.join(2).machines.map(found);
  for (const machine of pair) await takeTest(machine, 1);
  const refuse = async (letter: string) => {
    const question = await askAndWait(here, letter);
    for (const machine of pair) machine.say({ tell: "refused", question });
    await settle();
    for (const machine of pair) machine.say();
    await settle();
  };
  await refuse("q");
  const soon = pair.map(testsOf);
  for (let minute = 0; minute < 10; minute += 1) {
    here.pass(59);
    for (const machine of pair) machine.say();
    await settle();
  }

  assert.deepEqual(soon, [1, 1]);
  here.pass(10);
  await refuse("n");
  await areAllTested(pair, 2);
});

test("a machine that answers for hours is tested again within two of them", async (t) => {
  const { here } = aTestedRoom(t);
  const pair = here.join(2).machines.map(found);
  for (const machine of pair) await takeTest(machine, 1);
  for (let minute = 0; minute < 112; minute += 1) {
    here.pass(59);
    for (const machine of pair) machine.say();
    await settle();
  }
  const question = await askAndWait(here, "q");
  await answer(pair, question, ["a", "a"]);

  await areAllTested(pair, 2);
});
