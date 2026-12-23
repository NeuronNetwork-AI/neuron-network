import test from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import { DONE } from "../session.cjs";
import { turnOn } from "./step-chain.ts";
import type { Story } from "./step-chain.ts";

const LIMIT = { timeout: 180_000 };
const SOON = { timeoutMs: 120_000 };
const PROMPT = [...Buffer.from("Hi, Lily. ")];
const REPLY = [...Buffer.from("Hello, Ben!")];
const MIB = 1 << 20;

async function heard(story: Story) {
  const told: string[] = [];
  const turn = await story.run({ onTokens: (tokens) => told.push(story.text(tokens)), ...SOON });
  return { ...turn, told, said: story.text(turn.tokens) };
}

test("a turn's words are told as they land, each once, and end when the model ends them", LIMIT, async (t) => {
  const { story } = await turnOn(t, { prompt: PROMPT, reply: REPLY });

  const { told, said, done, replans } = await heard(story);

  assert.equal(said, "Hello, Ben!");
  assert.equal(told.join(""), "Hello, Ben!");
  assert.ok(told.length > 1);
  assert.deepEqual([done, replans], [DONE.ended, 0]);
});

test("a turn stops at the most words it was given", LIMIT, async (t) => {
  const { story } = await turnOn(t, { prompt: PROMPT, reply: REPLY, maxNew: 5 });

  const { said, done } = await heard(story);

  assert.deepEqual([said, done], ["Hello", DONE.limit]);
});

test("a turn is told to be writing only once its prompt has been read", LIMIT, async (t) => {
  const { story } = await turnOn(t, { prompt: PROMPT, reply: REPLY });
  const progress: boolean[] = [];

  await story.run({ onProgress: ({ writing }) => progress.push(writing), ...SOON });

  assert.deepEqual([progress[0], progress.at(-1)], [false, true]);
});

const TROUBLES: [what: string, unitsOf: (step: number) => number | null][] = [
  ["the node refuses", (n) => (n === 3 ? null : 8)],
  ["does less than planned", (n) => (n === 3 ? 1 : 8)],
  ["lands without doing anything", (n) => (n === 3 ? 0 : 8)],
];

for (const [what, unitsOf] of TROUBLES) {
  test(`a Step that ${what} is planned again, and no word is lost or told twice`, LIMIT, async (t) => {
    const { story } = await turnOn(t, { prompt: PROMPT, reply: REPLY, maxNew: 11, unitsOf });

    const { told, said, done, replans } = await heard(story);

    assert.equal(said, "Hello, Ben!");
    assert.equal(told.join(""), "Hello, Ben!");
    assert.equal(done, DONE.limit);
    assert.ok(replans > 0);
  });
}

test("a chain slow to land its Steps is waited for, not sent them again", LIMIT, async (t) => {
  const { story } = await turnOn(t, { prompt: PROMPT, reply: REPLY, landsAt: (read) => (read % 6 === 0 ? 4 : 0) });

  const { said, replans } = await heard(story);

  assert.deepEqual([said, replans], ["Hello, Ben!", 0]);
});

test("a long turn keeps at most 68 Steps waiting, and sends more as they land", LIMIT, async (t) => {
  const { story, chain } = await turnOn(t, { prompt: PROMPT, reply: Buffer.alloc(120, "a") });

  const { said, replans } = await heard(story);

  assert.deepEqual([said.length, replans], [120, 0]);
  assert.equal(chain.mostWaiting, 68);
});

test("a turn whose Steps never land is given up after its time", LIMIT, async (t) => {
  const { story } = await turnOn(t, { prompt: PROMPT, reply: REPLY, landsAt: () => 0 });

  await assert.rejects(story.run({ timeoutMs: 200 }), /the turn timed out/);
});

test("a turn whose Steps land but never get anywhere is given up", LIMIT, async (t) => {
  const { story } = await turnOn(t, { prompt: PROMPT, reply: REPLY, unitsOf: () => 0, landsAt: () => 100 });

  await assert.rejects(story.run(SOON), /Steps keep landing without the progress planned/);
});

test("a model too big to bring every word's part waits for each word before the next Step", LIMIT, async (t) => {
  const info = { parts: [1, 1, 1, 40 * MIB, 40 * MIB], logits_in_session: true, classifier_unit_parts: [[3], [4]] };
  const { story } = await turnOn(t, { info, prompt: PROMPT, reply: REPLY });

  const { said, done, replans } = await heard(story);

  assert.deepEqual([said, done, replans], ["Hello, Ben!", DONE.ended, 0]);
});

test("a model with more than 65,536 words has its words read whole", LIMIT, async (t) => {
  const { story } = await turnOn(t, { info: { token_bytes: 4 }, prompt: [1, 65_537, 151_935], reply: [] });

  assert.deepEqual((await story.read()).tokens, [1, 65_537, 151_935]);
});

test("a session that has gone, or belongs to another program, is refused by name", LIMIT, async (t) => {
  const { story, connection, chain } = await turnOn(t, { prompt: PROMPT, reply: REPLY });
  const refused = { message: `no session at ${story.session.toBase58()}` };

  connection.getAccountInfo = async () => null;
  await assert.rejects(story.run(SOON), refused);
  connection.getAccountInfo = async () => ({ ...chain.account(), owner: Keypair.generate().publicKey });
  await assert.rejects(story.run(SOON), refused);
});

test("a letter split over two tokens is put back together", LIMIT, async (t) => {
  const { story } = await turnOn(t, { prompt: PROMPT, reply: [] });

  assert.equal(story.text([0x63, 0x61, 0x66, 0xc3, 0xa9]), "café");
});
