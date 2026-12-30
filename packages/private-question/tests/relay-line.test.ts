import test from "node:test";
import assert from "node:assert";
import type { Order, Question } from "../relay/index.ts";
import { PrivateRelay } from "../relay/index.ts";

const ROOM = 1_000_000;
const names = (from: number, count: number): string[] => Array.from({ length: count }, (_, at) => `m${from + at}`);
const question = (id: string, group = names(0, 8), bytes = 100): Question => ({ id, group, bytes });

function relayWith(free: readonly string[]): PrivateRelay {
  const relay = new PrivateRelay(ROOM);
  for (const machine of free) relay.ready(machine);
  return relay;
}

const pairIn = (orders: readonly Order[]): string[] => orders.flatMap((order) => (order.do === "answer" ? [...order.machines].sort() : []));

test("a question goes to two different free machines of its own group", () => {
  const orders = relayWith(["m3", "m5", "m20", "m21"]).ask(question("a"));

  assert.deepStrictEqual(pairIn(orders), ["m3", "m5"]);
});

test("the pair is picked at random: every machine of the group is picked about as often", () => {
  const picked = new Map<string, number>();
  for (let round = 0; round < 2_000; round += 1) {
    for (const machine of pairIn(relayWith(names(0, 8)).ask(question("a")))) picked.set(machine, (picked.get(machine) ?? 0) + 1);
  }

  assert.deepStrictEqual([...picked.keys()].sort(), names(0, 8));
  for (const [machine, times] of picked) assert.ok(times > 350 && times < 650, `${machine} was picked ${times} times`);
});

test("with one machine free a question waits, and starts once a second is", () => {
  const relay = relayWith(["m0"]);

  assert.deepStrictEqual(relay.ask(question("a")), []);
  assert.strictEqual(relay.aheadOf("a"), 0);
  assert.deepStrictEqual(relay.ready("m9"), []);
  assert.deepStrictEqual(pairIn(relay.ready("m1")), ["m0", "m1"]);
  assert.strictEqual(relay.aheadOf("a"), null);
});

test("questions start in the order they came in, and each person sees how many are ahead", () => {
  const relay = relayWith([]);
  for (const id of ["a", "b", "c"]) relay.ask(question(id));

  assert.deepStrictEqual(["a", "b", "c"].map((id) => relay.aheadOf(id)), [0, 1, 2]);
  const started = names(0, 4).flatMap((machine) => relay.ready(machine));
  assert.deepStrictEqual(started.map((order) => (order.do === "answer" ? order.question : order.do)), ["a", "b"]);
  assert.strictEqual(relay.aheadOf("c"), 0);
});

test("a question that can start doesn't wait for an earlier one whose machines are busy", () => {
  const relay = relayWith([]);
  relay.ask(question("early", names(0, 8)));
  relay.ask(question("later", names(10, 8)));
  relay.ready("m10");

  assert.deepStrictEqual(pairIn(relay.ready("m11")), ["m10", "m11"]);
  assert.strictEqual(relay.aheadOf("early"), 0);
});

test("a machine writes one answer at a time, and one that left is not asked", () => {
  const relay = relayWith(names(0, 3));
  relay.gone("m2");

  assert.deepStrictEqual(pairIn(relay.ask(question("a"))), ["m0", "m1"]);
  assert.deepStrictEqual(relay.ask(question("b")), []);
});

test("a group that is too small, too large or names a machine twice is refused", () => {
  const relay = relayWith([]);
  const refused = [names(0, 7), names(0, 21), [...names(0, 8), "m0"]].flatMap((group) => relay.ask(question("a", group)));

  assert.deepStrictEqual(refused, Array.from({ length: 3 }, () => ({ do: "tell-no-answer", question: "a", why: "bad-group" })));
  assert.deepStrictEqual(relay.ask(question("a", names(0, 20))), []);
});

test("the questions held never take more room than they may, and room comes back", () => {
  const relay = relayWith([]);
  relay.ask(question("a", names(0, 8), 600_000));

  assert.deepStrictEqual(relay.ask(question("b", names(0, 8), 400_001)), [{ do: "tell-no-answer", question: "b", why: "line-full" }]);
  relay.cancel("a");
  assert.deepStrictEqual(relay.ask(question("b", names(0, 8), 400_001)), []);
  assert.strictEqual(relay.aheadOf("b"), 0);
});

test("the same question sent twice is answered once", () => {
  const relay = relayWith([]);
  relay.ask(question("a"));

  assert.deepStrictEqual(relay.ask(question("a")), []);
  assert.strictEqual(relay.aheadOf("a"), 0);
  relay.ready("m0");
  assert.deepStrictEqual(pairIn(relay.ready("m1")), ["m0", "m1"]);
  relay.ready("m2");
  assert.deepStrictEqual(relay.ready("m3"), []);
});

test("somebody who stops waiting leaves the line, and stopping an answer frees its machines without a mark", () => {
  const relay = relayWith([]);
  relay.ask(question("a"));
  relay.ask(question("b"));
  assert.deepStrictEqual(relay.cancel("a"), []);
  relay.ready("m0");
  assert.deepStrictEqual(pairIn(relay.ready("m1")), ["m0", "m1"]);

  const [stop, ...more] = relay.cancel("b");
  assert.deepStrictEqual([stop?.do, stop?.do === "stop" && [...stop.machines].sort(), more], ["stop", ["m0", "m1"], []]);
  assert.deepStrictEqual([relay.ready("m0"), relay.ready("m1"), relay.cancel("b")], [[], [], []]);
});

test("a question locked again for other machines keeps its place, and the room it took is given back", () => {
  const relay = new PrivateRelay(300);
  for (const id of ["a", "b", "c"]) relay.ask(question(id));

  assert.deepStrictEqual(relay.lockedAgain("a", question("a2", names(10, 8))), []);

  assert.deepStrictEqual(["a", "a2", "b", "c"].map((id) => relay.aheadOf(id)), [null, 0, 1, 2]);
  assert.strictEqual(relay.hasRoomFor(1), false);
  relay.ready("m10");
  assert.deepStrictEqual(pairIn(relay.ready("m11")), ["m10", "m11"]);
});

test("a question machines have begun, or nobody asked, can't be locked again", () => {
  const relay = relayWith(["m0", "m1"]);
  relay.ask(question("a"));

  assert.strictEqual(relay.lockedAgain("a", question("a2")), null);
  assert.strictEqual(relay.lockedAgain("never", question("n2")), null);
  relay.late("a", "m0");
  assert.strictEqual(relay.lockedAgain("a", question("a2")), null);
});
