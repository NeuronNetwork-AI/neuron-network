import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { found } from "../../../../tests/shared/found.ts";
import type { Guests } from "../ports.ts";
import { keypair, place, told, world } from "./fixtures/world.ts";

const LIMIT = { timeout: 30_000 };
const MIA = { wallet: keypair().publicKey.toBase58(), by: "Ann", name: "Mia", trait: "shy", type: "cat", love: "the moon", about: "a shy cat who loves the moon" };

type Again = NonNullable<Parameters<typeof told>[2]> & { change?: (w: ReturnType<typeof world>) => void };

async function toldTwice(t: TestContext, { change = () => {}, ...second }: Again) {
  const dir = place(t);
  const w = world();
  const first = await told(dir, w, { turns: 2 });
  await first.story.run();
  change(w);
  const next = await told(dir, w, { turns: 4, ...second });
  return { ...next, before: first.events, w };
}

test("the story is on a new chain when the chain has another start, or was made again", LIMIT, async (t) => {
  const another = await toldTwice(t, { change: (w) => { w.chains = 2; w.chain = w.boot(false); } });
  assert.deepEqual([another.story.chainNo, another.story.info().turnsOnChain], [2, 0]);
  const again = await toldTwice(t, { change: (w) => { w.chain = w.boot(true); } });
  assert.deepEqual([again.story.chainNo, again.story.info().turnsOnChain], [2, 0]);
  const same = await toldTwice(t, { change: (w) => { w.chain = w.boot(false); } });
  assert.deepEqual([same.story.chainNo, same.story.info().turnsOnChain], [1, 2]);
});

test("the story keeps the seed it began with", LIMIT, async (t) => {
  const { story, events } = await toldTwice(t, { change: (w) => { w.chain = w.boot(false); }, seed: 99 });
  await story.run();
  assert.equal(found(events("turn")[0]).seed, 6 * 1000003 + 3 * 7919);
});

test("after a restart the next friend talks to the one who spoke last", LIMIT, async (t) => {
  const { story, before, events } = await toldTwice(t, { change: (w) => { w.chain = w.boot(false); } });
  await story.run();
  const { cast } = story.hello();
  const nameOf = (id: string) => found(cast.find((voice) => voice.id === id)).name;
  const last = found(before("end").at(-1));
  const reply = found(events("turn")[1]);
  assert.notEqual(nameOf(last.who), "Lily");
  assert.equal(reply.question, `What does ${nameOf(reply.who)} say to ${nameOf(last.who)}?`);
});

test("a kept chain that comes back made anew is told as a new one", LIMIT, async (t) => {
  const w = world();
  w.keepsChain = false;
  const { story, events } = await told(place(t), w, { turns: 2, kept: true });
  w.reply = () => { w.reply = null; w.breaks = 1; return null; };
  await story.run();
  assert.deepEqual([story.chainNo, events("chain").length], [2, 1]);
});

test("a kept chain is never changed for a fresh one on a schedule", LIMIT, async (t) => {
  const w = world();
  const { story } = await told(place(t), w, { turns: 4, kept: true, seasonTurns: 2 });
  await story.run();
  assert.deepEqual([w.restarts, story.chainNo], [0, 1]);
});

test("no turn is being written while the chain starts again", LIMIT, async (t) => {
  const w = world();
  const seen: unknown[] = [];
  const { story } = await told(place(t), w, { turns: 2, restart: async () => { seen.push(story.info().now); await w.restart(); } });
  w.reply = () => { w.reply = null; w.breaks = 1; return null; };
  await story.run();
  assert.deepEqual(seen, [null]);
});

test("the time a turn takes is mostly what it was before, and a little of the latest", LIMIT, async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  const took = [1000, 2000];
  const { story } = await told(place(t), world(), { turns: 2, pauseMs: 1, sleep: async () => t.mock.timers.tick(found(took.shift())) });
  await story.run();
  assert.equal(story.turnMs, 1200);
});

test("the pages hear who plays before each turn, and a welcome that comes up empty is said so", LIMIT, async (t) => {
  const did: string[] = [];
  const guests: Guests = { announce: () => did.push("announce"), turn: () => ({ guest: MIA, step: "arrives" }), playing: () => [], staying: () => null, wrote: () => did.push("wrote"), passed: () => did.push("passed"), noteLine: () => {}, saidOf: () => 0, listing: () => [], toJSON: () => ({}) };
  const w = world();
  w.reply = (question, k) => (k > 1 ? "The story goes on" : null);
  const { story } = await told(place(t), w, { turns: 2, profiles: { guests, info: () => ({}), noteAsk: () => {} } });
  await story.run();
  assert.deepEqual(did, ["announce", "announce", "passed"]);
});

test("a long story saves its latest two hundred lines, and fifty of each friend's", { timeout: 60_000 }, async (t) => {
  const { story, state } = await told(place(t), world(), { turns: 260 });
  await story.run();
  const { lines, voices } = found(state.load());
  assert.equal(lines.length, 200);
  assert.deepEqual(voices.map((voice) => voice.lines.length), [50, 50, 50, 50]);
});
