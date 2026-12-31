import test from "node:test";
import assert from "node:assert";
import type { Order, SignedBy } from "../relay/index.ts";
import { PrivateRelay } from "../relay/index.ts";
import { found } from "../../../tests/shared/found.ts";
import { GROUP, NAMES, saidBy } from "./a-signature.ts";

const NOW = 1_800_000_000;
const RIGHT = 1;
const signerOf = (machine: string) => found(GROUP.find((signer) => signer.machine === machine));
const machinesAsked = (orders: readonly Order[]): readonly string[] => orders.flatMap((order) => (order.do === "answer" ? order.machines : []));
const kinds = (orders: readonly Order[]): string[] => orders.map((order) => order.do);
const attemptIn = (orders: readonly Order[]): number => found(orders.flatMap((order) => (order.do === "sign" ? [order.attempt] : []))[0]);

class Asked {
  readonly relay = new PrivateRelay(1_000);
  pair: readonly string[] = [];

  constructor(group = NAMES.slice(0, 8)) {
    this.relay.ask({ id: "q", group, bytes: 1 });
  }

  free(count: number): void {
    const next = NAMES.slice(this.pair.length, this.pair.length + count);
    this.pair = [...this.pair, ...next];
    for (const machine of next) this.relay.ready(machine);
  }

  async both(one: readonly [number, number], other: readonly [number, number]): Promise<Order[]> {
    const [first, second] = [found(NAMES[one[0]]), found(NAMES[other[0]])];
    const asked = [...this.relay.written("q", first, NOW), ...this.relay.written("q", second, NOW)];
    await this.sign(attemptIn(asked), await saidBy(signerOf(first), { answer: one[1] }));
    return this.sign(attemptIn(asked), await saidBy(signerOf(second), { answer: other[1] }));
  }

  sign(attempt: number, signed: SignedBy): Promise<Order[]> {
    return this.relay.signed({ question: "q", attempt, signed });
  }
}

const named = (from: number, to: number): string[] => NAMES.slice(from, to).sort();
const marked = (orders: readonly Order[]): string[] => orders.flatMap((order) => (order.do === "mark-wrong" ? [order.mark.wrong.machine] : [])).sort();

test("the answer is passed on once both machines have signed the same fingerprints", async () => {
  const asked = new Asked();
  asked.free(2);
  const delivered = await asked.both([0, RIGHT], [1, RIGHT]);

  assert.deepStrictEqual(kinds(delivered), ["deliver"]);
  const [order] = delivered;
  assert.deepStrictEqual(order?.do === "deliver" && [order.at, order.agreed.map(({ machine }) => machine).sort()], [NOW, named(0, 2)]);
  assert.deepStrictEqual(asked.relay.cancel("q"), []);
});

test("both are asked to sign only once both have written, with the lower key named before the other", () => {
  const asked = new Asked();
  asked.free(2);

  assert.deepStrictEqual(asked.relay.written("q", found(NAMES[0]), NOW), []);
  assert.deepStrictEqual(asked.relay.written("q", found(NAMES[0]), NOW), []);
  assert.deepStrictEqual(asked.relay.written("q", found(NAMES[1]), NOW), [{ do: "sign", question: "q", attempt: 0, machines: named(0, 2), at: NOW }]);
  assert.deepStrictEqual(asked.relay.written("q", found(NAMES[1]), NOW + 1), []);
});

test("when they disagree, a fresh pair without either is asked, and the machine it doesn't match is marked with the proof", async () => {
  const asked = new Asked();
  asked.free(2);
  const disagreed = await asked.both([0, RIGHT], [1, 2]);
  assert.deepStrictEqual(kinds(disagreed), ["retest", "check-again"]);
  asked.relay.ready(found(NAMES[0]));
  asked.relay.ready(found(NAMES[1]));
  asked.free(2);
  const settled = await asked.both([2, RIGHT], [3, RIGHT]);

  assert.deepStrictEqual(kinds(settled), ["deliver", "mark-wrong"]);
  assert.deepStrictEqual(marked(settled), [NAMES[1]]);
  const proof = settled.flatMap((order) => (order.do === "mark-wrong" ? order.mark.agreed.map(({ machine }) => machine) : []));
  assert.deepStrictEqual(proof.sort(), named(2, 4));
});

test("when the fresh pair matches neither, both are marked", async () => {
  const asked = new Asked();
  asked.free(2);
  await asked.both([0, 2], [1, 3]);
  asked.free(2);

  assert.deepStrictEqual(marked(await asked.both([2, RIGHT], [3, RIGHT])), named(0, 2));
});

test("after three fresh pairs that don't agree the person is told, and nobody is marked, because nobody was proven wrong", async () => {
  const asked = new Asked();
  const all: Order[] = [];
  for (const first of [0, 2, 4, 6]) {
    asked.free(2);
    all.push(...(await asked.both([first, RIGHT], [first + 1, 2])));
  }

  assert.deepStrictEqual(kinds(all), ["retest", "check-again", "retest", "check-again", "retest", "check-again", "retest", "tell-no-answer"]);
  assert.deepStrictEqual(all.at(-1), { do: "tell-no-answer", question: "q", why: "machines-disagree" });
  assert.deepStrictEqual(all.flatMap((order) => (order.do === "retest" ? order.machines : [])).sort(), named(0, 8));
});

test("a machine that claims another question is re-tested and not marked, because its signature proves nothing about this one", async () => {
  const asked = new Asked();
  asked.free(2);
  asked.relay.written("q", found(NAMES[0]), NOW);
  asked.relay.written("q", found(NAMES[1]), NOW);
  await asked.sign(0, await saidBy(found(GROUP[0]), { answer: 2, question: 9 }));
  assert.deepStrictEqual(kinds(await asked.sign(0, await saidBy(found(GROUP[1]), { answer: RIGHT }))), ["retest", "check-again"]);
  asked.free(2);

  assert.deepStrictEqual(kinds(await asked.both([2, RIGHT], [3, RIGHT])), ["deliver"]);
});

test("the same answer signed for another question, time or pair is no agreement", async () => {
  for (const different of [{ rest: 9 }, { question: 9 }]) {
    const asked = new Asked();
    asked.free(2);
    asked.relay.written("q", found(NAMES[0]), NOW);
    asked.relay.written("q", found(NAMES[1]), NOW);
    await asked.sign(0, await saidBy(found(GROUP[0]), { answer: RIGHT, ...different }));

    assert.deepStrictEqual(kinds(await asked.sign(0, await saidBy(found(GROUP[1]), { answer: RIGHT }))), ["retest", "check-again"]);
  }
});

test("a machine that disagreed gets no other question until it has been re-tested", async () => {
  const asked = new Asked();
  asked.free(2);
  const [first, second] = [found(NAMES[0]), found(NAMES[1])];
  const attempt = attemptIn([...asked.relay.written("q", first, NOW), ...asked.relay.written("q", second, NOW)]);
  asked.relay.ready(first);
  asked.relay.ready(second);
  await asked.sign(attempt, await saidBy(found(GROUP[0]), { answer: RIGHT }));
  await asked.sign(attempt, await saidBy(found(GROUP[1]), { answer: 2 }));

  assert.deepStrictEqual(asked.relay.ask({ id: "next", group: NAMES.slice(0, 8), bytes: 1 }), []);
  asked.relay.cancel("q");
  asked.relay.ready(first);
  assert.deepStrictEqual([...machinesAsked(asked.relay.ready(second))].sort(), named(0, 2));
});

test("a signature sent before both were asked to sign is not taken", async () => {
  const asked = new Asked();
  asked.free(2);
  asked.relay.written("q", found(NAMES[0]), NOW);
  await asked.sign(0, await saidBy(found(GROUP[0]), { answer: RIGHT, rest: 9 }));
  asked.relay.written("q", found(NAMES[1]), NOW);

  assert.deepStrictEqual(await asked.sign(0, await saidBy(found(GROUP[1]), { answer: RIGHT })), []);
});

test("a signature given for the machine that was replaced isn't used with the new one", async () => {
  const asked = new Asked();
  asked.free(2);
  asked.relay.written("q", found(NAMES[0]), NOW);
  asked.relay.written("q", found(NAMES[1]), NOW);
  await asked.sign(0, await saidBy(found(GROUP[0]), { answer: RIGHT, rest: 9 }));
  asked.relay.late("q", found(NAMES[1]));
  asked.relay.ready(found(NAMES[2]));
  asked.relay.written("q", found(NAMES[2]), NOW);

  assert.deepStrictEqual(await asked.sign(1, await saidBy(found(GROUP[2]), { answer: RIGHT })), []);
  assert.deepStrictEqual(kinds(await asked.sign(1, await saidBy(found(GROUP[0]), { answer: RIGHT }))), ["deliver"]);
});

test("a stalled machine is marked late and replaced, and the other keeps what it wrote", async () => {
  const asked = new Asked();
  asked.free(2);
  asked.relay.written("q", found(NAMES[0]), NOW);
  const [slow, other, third] = [found(NAMES[1]), found(NAMES[0]), found(NAMES[2])];

  assert.deepStrictEqual(asked.relay.late("q", slow), [{ do: "stop", question: "q", machines: [slow] }, { do: "mark-late", question: "q", machine: slow }]);
  assert.strictEqual(asked.relay.aheadOf("q"), 0);
  assert.deepStrictEqual(asked.relay.ready(slow), []);
  assert.deepStrictEqual(machinesAsked(asked.relay.ready(third)), [third]);
  assert.deepStrictEqual(asked.relay.written("q", third, NOW + 9), [{ do: "sign", question: "q", attempt: 1, machines: [other, third].sort(), at: NOW + 9 }]);
});

test("when both stall, a whole pair is asked", () => {
  const asked = new Asked();
  asked.free(2);
  asked.relay.gone(found(NAMES[0]));
  asked.relay.gone(found(NAMES[1]));

  assert.deepStrictEqual(asked.relay.ready(found(NAMES[2])), []);
  assert.deepStrictEqual([...machinesAsked(asked.relay.ready(found(NAMES[3])))].sort(), named(2, 4));
});

test("a question sent back to the line keeps its turn ahead of those that came later", () => {
  const asked = new Asked();
  asked.free(2);
  asked.relay.ask({ id: "later", group: NAMES.slice(0, 8), bytes: 1 });
  asked.relay.gone(found(NAMES[0]));

  assert.deepStrictEqual([asked.relay.aheadOf("q"), asked.relay.aheadOf("later")], [0, 1]);
  assert.deepStrictEqual(asked.relay.ready(found(NAMES[2])).map((order) => order.do === "answer" && order.question), ["q"]);
});

test("a machine that starts afresh in the middle of an answer has dropped it", () => {
  const asked = new Asked();
  asked.free(2);

  assert.deepStrictEqual(kinds(asked.relay.ready(found(NAMES[0]))), ["stop", "mark-late"]);
});

test("a signature that doesn't fit counts as no reply, and an old one is ignored", async () => {
  const asked = new Asked();
  asked.free(2);
  asked.relay.written("q", found(NAMES[0]), NOW);
  asked.relay.written("q", found(NAMES[1]), NOW);
  const good = await saidBy(found(GROUP[0]), { answer: RIGHT });
  assert.deepStrictEqual(await asked.sign(0, { ...good, machine: found(NAMES[1]) }), [{ do: "mark-late", question: "q", machine: NAMES[1] }]);
  assert.deepStrictEqual(await asked.sign(0, good), []);
  asked.relay.ready(found(NAMES[2]));
  asked.relay.written("q", found(NAMES[2]), NOW);

  assert.deepStrictEqual(await asked.sign(0, good), []);
  assert.deepStrictEqual(await asked.sign(1, await saidBy(found(GROUP[2]), { answer: RIGHT })), []);
  assert.deepStrictEqual(kinds(await asked.sign(1, good)), ["deliver"]);
});

test("a question whose group has too few machines left is given up, and the one still writing is stopped", () => {
  const asked = new Asked();
  asked.free(2);
  for (const at of [0, 1, 2, 3, 4, 5]) {
    asked.relay.late("q", found(NAMES[at]));
    asked.relay.ready(found(NAMES[at + 2]));
  }
  const [stop, late, ...given] = asked.relay.late("q", found(NAMES[6]));

  assert.deepStrictEqual([stop?.do, late?.do], ["stop", "mark-late"]);
  assert.deepStrictEqual(given, [
    { do: "stop", question: "q", machines: [NAMES[7]] },
    { do: "tell-no-answer", question: "q", why: "no-machines-left" },
  ]);
  assert.strictEqual(asked.relay.aheadOf("q"), null);
});
