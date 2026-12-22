"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Keypair } = require("@solana/web3.js");
const { ed25519 } = require("@noble/curves/ed25519");
const { WorkLink, LinkError, HEADINGS } = require("./link.cjs");

const GENESIS = "GenesisHash1111111111111111111111111111111";
const MODEL = Keypair.generate().publicKey.toBase58();
const NOW_S = 1_800_000_000;
const FINGERPRINT = "ab".repeat(32);

/** A machine that signs its calls as `neuron-node write` does. */
function machine() {
  const pair = Keypair.generate();
  const key = pair.publicKey.toBase58();
  const sign = (route, call, { at = NOW_S, genesis = GENESIS } = {}) => {
    const body = `${HEADINGS[route]}\n${JSON.stringify({ v: 1, genesis, at, call })}`;
    return { route, key, body, signature: Buffer.from(ed25519.sign(Buffer.from(body), pair.secretKey.subarray(0, 32))).toString("base64") };
  };
  return {
    key,
    take: (over = {}, signing) => sign("take", { models: [MODEL], room: 1, holding: [], waitMs: 50, ...over }, signing),
    words: (conversation) => sign("words", { words: [{ conversation, requestSlot: 7, from: 0, tokens: [1, 2] }] }),
    answer: (conversation, over = {}) => sign("answers", { answers: [{ conversation, request_slot: 7, tokens: [5, 6, 2], ended: 1, rng: 9, fingerprint: FINGERPRINT, positions_read: 3, positions_written: 3, ...over }] }),
  };
}

function linked(over = {}) {
  return new WorkLink({ genesis: () => GENESIS, standing: () => ({ written: 4, late: 1, wrong: 0, behind: 2 }), chances: 3, now: () => NOW_S * 1000, ...over });
}

const job = (conversation = "Conversation111111111111111111111111111111") => ({ conversation, requestSlot: 7, account: "AAAA", model: MODEL });
const times = { handOutMs: 1000, withinMs: 1000 };

test("a machine with a private question waiting is given it on its next take, in the shape the node gives work", async () => {
  const link = linked();
  const m = machine();
  link.give(m.key, job(), times).catch(() => {});
  const said = await link.call(m.take());
  assert.equal(said.status, 200);
  assert.deepEqual(said.body, {
    jobs: [{ conversation: job().conversation, requestSlot: 7, account: "AAAA", withinMs: 1000 }],
    standing: { written: 4, late: 1, wrong: 0, behind: 2 },
    chances: 3,
    sharePct: 100,
  });
});

test("a take with no private question for its machine goes on to the node", async () => {
  const link = linked();
  link.give(machine().key, job(), times).catch(() => {});
  assert.equal(await link.call(machine().take()), null);
});

test("a take someone else signed, or for another chain, or from another time, gets no private question", async () => {
  const link = linked();
  const m = machine();
  link.give(m.key, job(), times).catch(() => {});
  const forged = { ...m.take(), signature: machine().take().signature };
  assert.equal(await link.call(forged), null);
  assert.equal(await link.call(m.take({}, { genesis: "another" })), null);
  assert.equal(await link.call(m.take({}, { at: NOW_S - 301 })), null);
  assert.equal(await link.call({ ...m.take(), body: m.take().body.replace(HEADINGS.take, HEADINGS.words) }), null);
  assert.equal((await link.call(m.take())).body.jobs.length, 1, "its own take still gets it");
});

test("a take seen once and sent again can't bring the next question", async () => {
  const link = linked();
  const m = machine();
  const first = m.take({}, { at: NOW_S - 10 });
  link.give(m.key, job("First11111111111111111111111111111111111111"), times).catch(() => {});
  await link.call(first);
  await link.call(m.answer("First11111111111111111111111111111111111111"));
  link.give(m.key, job("Second1111111111111111111111111111111111111"), times).catch(() => {});
  assert.equal(await link.call(first), null, "the same take again");
  assert.equal(await link.call(m.take({}, { at: NOW_S - 20 })), null, "an older one");
  assert.equal((await link.call(m.take())).body.jobs[0].conversation, "Second1111111111111111111111111111111111111");
});

test("a machine still writing other work, or with no room, gets the question only once it is free", async () => {
  const link = linked();
  const m = machine();
  link.give(m.key, job(), times).catch(() => {});
  assert.equal(await link.call(m.take({ holding: [{ conversation: "x", requestSlot: 1 }] })), null);
  assert.equal(await link.call(m.take({ room: 0 })), null);
  assert.equal(await link.call(m.take({ models: [] })), null, "nor one that doesn't hold the model");
  assert.equal((await link.call(m.take())).body.jobs.length, 1);
});

test("while it writes the question its takes are held and bring no work, and once it has answered they go on", async () => {
  const link = linked();
  const m = machine();
  const answered = link.give(m.key, job(), times);
  await link.call(m.take());
  const held = await link.call(m.take({ holding: [{ conversation: job().conversation, requestSlot: 7 }], waitMs: 30 }));
  assert.deepEqual(held.body.jobs, [], "after its wait, no work");
  const waiting = link.call(m.take({ holding: [{ conversation: job().conversation, requestSlot: 7 }], waitMs: 5000 }));
  await link.call(m.answer(job().conversation));
  assert.equal(await waiting, null, "the held take goes on to the node");
  assert.deepEqual((await answered).tokens, [5, 6, 2]);
});

test("the words of a private answer are dropped, and other words go on to the node", async () => {
  const link = linked();
  const m = machine();
  link.give(m.key, job(), times).catch(() => {});
  assert.deepEqual(await link.call(m.words(job().conversation)), { status: 204, body: null });
  assert.equal(await link.call(m.words("Public11111111111111111111111111111111111111")), null);
});

test("the answer is taken from the machine it was given to and never goes on", async () => {
  const link = linked();
  const [m, other] = [machine(), machine()];
  const answered = link.give(m.key, job(), times);
  await link.call(m.take());
  assert.equal((await link.call({ ...m.answer(job().conversation), signature: other.answer(job().conversation).signature })).status, 403);
  assert.deepEqual((await link.call(other.answer(job().conversation))).body.answers, ["not yours"]);
  assert.deepEqual(await link.call(m.answer(job().conversation)), { status: 200, body: { answers: ["taken"], standing: { written: 4, late: 1, wrong: 0, behind: 2 } } });
  assert.equal((await answered).fingerprint, FINGERPRINT);
  assert.equal(await link.call(m.answer("Public11111111111111111111111111111111111111")), null, "a public answer goes on");
});

test("something that isn't an answer ends the question as wrong", async () => {
  const link = linked();
  const m = machine();
  const answered = link.give(m.key, job(), times);
  await link.call(m.take());
  assert.deepEqual((await link.call(m.answer(job().conversation, { fingerprint: "no" }))).body.answers, ["wrong"]);
  await assert.rejects(answered, (e) => e instanceof LinkError && e.reason === "wrong");
});

test("a machine that never asks for work, or never answers, ends the question with the reason", async () => {
  const link = linked();
  const m = machine();
  await assert.rejects(link.give(m.key, job(), { handOutMs: 10, withinMs: 1000 }), (e) => e.reason === "unreached");
  const late = link.give(m.key, job(), { handOutMs: 1000, withinMs: 10 });
  await link.call(m.take({}, { at: NOW_S + 1 }));
  await assert.rejects(late, (e) => e.reason === "late");
  assert.deepEqual(link.working([m.key], MODEL), [m.key], "nothing of either is kept, and the machine is free again");
});

test("the machines working are those that asked for work lately with the model, and have no question in hand", async () => {
  let now = NOW_S * 1000;
  const link = linked({ now: () => now });
  const [a, b, c, d] = [machine(), machine(), machine(), machine()];
  await link.call(a.take());
  await link.call(b.take({ models: [] }));
  await link.call(c.take());
  link.give(c.key, job(), times).catch(() => {});
  const keys = [a.key, b.key, c.key, d.key];
  assert.deepEqual(link.working(keys, MODEL), [a.key]);
  now += 61_000;
  assert.deepEqual(link.working(keys, MODEL), [], "a minute later nobody has asked");
});

test("two machines given the same question each answer it for themselves", async () => {
  const link = linked();
  const [m, n] = [machine(), machine()];
  const [first, second] = [link.give(m.key, job(), times), link.give(n.key, job(), times)];
  await link.call(m.take());
  await link.call(n.take());
  assert.deepEqual((await link.call(m.answer(job().conversation))).body.answers, ["taken"]);
  assert.deepEqual(await link.call(n.words(job().conversation)), { status: 204, body: null }, "its words are still dropped");
  assert.deepEqual((await link.call(n.answer(job().conversation, { tokens: [9] }))).body.answers, ["taken"]);
  assert.deepEqual([(await first).tokens, (await second).tokens], [[5, 6, 2], [9]]);
  assert.equal(await link.call(m.words(job().conversation)), null, "once both answered, nothing of it is private any more");
});
