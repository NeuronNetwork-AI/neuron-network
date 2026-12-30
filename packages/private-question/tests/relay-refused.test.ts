import test from "node:test";
import assert from "node:assert";
import { found } from "../../../tests/shared/found.ts";
import type { Order } from "../relay/index.ts";
import { PrivateRelay } from "../relay/index.ts";
import { NAMES } from "./a-signature.ts";

const NOW = 1_800_000_000;
const [ONE, OTHER, THIRD, FOURTH] = [found(NAMES[0]), found(NAMES[1]), found(NAMES[2]), found(NAMES[3])];

function askedOf(...machines: string[]): PrivateRelay {
  const relay = new PrivateRelay(1);
  relay.ask({ id: "q", group: NAMES.slice(0, 8), bytes: 1 });
  for (const machine of machines) relay.ready(machine);
  return relay;
}

const unreadable: Order = { do: "tell-no-answer", question: "q", why: "unreadable" };
const passOver = (machine: string): Order => ({ do: "pass-over", question: "q", machine });
const answerBy = (machine: string): Order => ({ do: "answer", question: "q", machines: [machine] });

test("a question neither machine can read is given up, nobody is marked, and no other machine is sent it", () => {
  const relay = askedOf(ONE, OTHER);
  relay.ready(THIRD);

  assert.deepStrictEqual(relay.refused("q", ONE, NOW), []);
  assert.deepStrictEqual(relay.refused("q", OTHER, NOW), [unreadable]);
  assert.deepStrictEqual(relay.ask({ id: "next", group: NAMES.slice(0, 8), bytes: 1 }), []);
});

test("a machine that refuses what the other can read is replaced and not marked, and the other doesn't write again", () => {
  const relay = askedOf(ONE, OTHER);
  relay.ready(THIRD);
  relay.refused("q", ONE, NOW);

  assert.deepStrictEqual(relay.written("q", OTHER, NOW), [passOver(ONE), answerBy(THIRD)]);
  assert.deepStrictEqual(relay.written("q", THIRD, NOW + 5).map((order) => order.do === "sign" && [...order.machines].sort()), [[OTHER, THIRD].sort()]);
});

test("a question that opens for one machine only is given up at the second refusal, so it can't go round the whole group", () => {
  const relay = askedOf(ONE, OTHER);
  relay.ready(THIRD);
  relay.ready(FOURTH);
  relay.written("q", ONE, NOW);

  const [passed, next] = relay.refused("q", OTHER, NOW);
  const replacing = next?.do === "answer" ? found(next.machines[0]) : "";

  assert.deepStrictEqual(passed, passOver(OTHER));
  assert.deepStrictEqual(relay.refused("q", replacing, NOW), [unreadable]);
});

test("a refusal counts once, and only from a machine that was asked", () => {
  const relay = askedOf(ONE, OTHER);

  assert.deepStrictEqual([relay.refused("q", ONE, NOW), relay.refused("q", ONE, NOW), relay.refused("q", FOURTH, NOW)], [[], [], []]);
  assert.deepStrictEqual(relay.refused("another", OTHER, NOW), []);
});

test("when the other one stalls, a third machine decides whether the question can be read", () => {
  const relay = askedOf(ONE, OTHER);
  relay.ready(THIRD);
  relay.refused("q", ONE, NOW);

  assert.deepStrictEqual(relay.late("q", OTHER), [{ do: "stop", question: "q", machines: [OTHER] }, { do: "mark-late", question: "q", machine: OTHER }, answerBy(THIRD)]);
  assert.deepStrictEqual(relay.refused("q", THIRD, NOW), [unreadable]);
});
