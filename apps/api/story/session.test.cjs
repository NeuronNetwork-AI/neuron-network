"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Keypair } = require("@solana/web3.js");
const { reattach, tokensFor } = require("./session.cjs");

const RUNNING = 0;
const ENDED = 1;
const ADDRESS = Keypair.generate().publicKey.toBase58();
const CHAIN = { llm: {}, model: {} };

function sessionOnChain(state) {
  const seen = { closed: 0 };
  const session = {
    read: async () => {
      if (!state) throw new Error("no such account");
      return { done: state.done, tokens: [...state.tokens] };
    },
    run: async () => {
      state.tokens.push(77);
      state.done = ENDED;
    },
    close: async () => {
      seen.closed += 1;
    },
  };
  return { Session: { attach: async () => session }, session, state, seen };
}

test("an answer a stop cut short is finished before the story carries on", async () => {
  const { Session, session, state } = sessionOnChain({ done: RUNNING, tokens: [1, 2, 3] });

  assert.equal(await reattach(Session, CHAIN, ADDRESS, [1, 2]), session);

  assert.deepEqual(state, { done: ENDED, tokens: [1, 2, 3, 77] });
});

test("a conversation the chain no longer has isn't carried on", async () => {
  const { Session } = sessionOnChain(null);

  assert.equal(await reattach(Session, CHAIN, ADDRESS, [1, 2]), null);
});

test("a conversation about another cast is closed and not carried on", async () => {
  const { Session, seen } = sessionOnChain({ done: ENDED, tokens: [1, 9, 3] });

  assert.equal(await reattach(Session, CHAIN, ADDRESS, [1, 2]), null);

  assert.equal(seen.closed, 1);
});

test("a conversation shorter than the cast's introduction is closed and not carried on", async () => {
  const { Session, seen } = sessionOnChain({ done: ENDED, tokens: [1] });

  assert.equal(await reattach(Session, CHAIN, ADDRESS, [1, 2]), null);

  assert.equal(seen.closed, 1);
});

const VOCAB = ["Hi", " caf", "\u00e9", "!"].map((piece) => Buffer.from(piece));
const HALVES = [Buffer.from([0xc3]), Buffer.from([0xa9]), Buffer.from("!")];
const speaking = (vocab) => ({ model: { vocab }, text: (tokens) => Buffer.concat(tokens.map((k) => vocab[k])).toString() });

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
