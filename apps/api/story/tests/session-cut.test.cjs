"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { DONE } = require("../../../../packages/lane-client/lane.cjs");
const { address } = require("./fixtures/world.ts");
const { reattach, tokensFor } = require("../session.ts");

const carriedOn = (session) => reattach({ attach: async () => session }, { llm: {}, model: {} }, address().toBase58(), [1, 2]);

test("an answer a stop cut short is finished before the story carries on", async () => {
  const state = { done: DONE.running, tokens: [1, 2, 3], nPrompt: 2 };
  const session = {
    read: async () => ({ ...state, tokens: [...state.tokens] }),
    run: async () => {
      state.tokens.push(77);
      state.done = DONE.ended;
    },
  };

  assert.equal(await carriedOn(session), session);

  assert.deepEqual(state, { done: DONE.ended, tokens: [1, 2, 3, 77], nPrompt: 2 });
});

test("a conversation the chain no longer has isn't carried on", async () => {
  const gone = { read: async () => { throw new Error("no such account"); } };

  assert.equal(await carriedOn(gone), null);
});

test("a conversation about another cast isn't carried on, even when it can't be closed", async () => {
  const other = { read: async () => ({ done: DONE.ended, tokens: [9, 9, 9], nPrompt: 2 }), close: async () => { throw new Error("no answer"); } };

  assert.equal(await carriedOn(other), null);
});

const VOCAB = ["Hi", " caf", "\u00e9", "!"].map((piece) => Buffer.from(piece));
const HALVES = [Buffer.from([0xc3]), Buffer.from([0xa9]), Buffer.from("!")];
const speaking = (vocab) => ({ model: { vocab }, text: (tokens) => Buffer.concat(tokens.map((token) => vocab[token])).toString() });

test("a line that ends on an accented letter keeps the pieces up to that letter", () => {
  assert.equal(tokensFor(speaking(VOCAB), [0, 1, 2, 3], "Hi caf\u00e9".length), 3);
});

test("a letter written in two pieces keeps both", () => {
  assert.equal(tokensFor(speaking(HALVES), [0, 1, 2], 1), 2);
});

test("a line that keeps nothing keeps no pieces, and one that keeps all keeps every piece", () => {
  const session = speaking(VOCAB);

  assert.equal(tokensFor(session, [0, 1, 2, 3], 0), 0);
  assert.equal(tokensFor(session, [0, 1, 2, 3], 8), 4);
});
