"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { DONE } = require("../../../../packages/lane-client/lane.cjs");
const { drawLine } = require("../drawing.ts");

const VOCAB = ['"Look', " at", " the", ' kite!"', " Ben"].map((word) => Buffer.from(word));
const WHO = { id: "ben", name: "Ben" };

function drawing(answers, recent = []) {
  const events = [];
  const session = {
    model: { vocab: VOCAB },
    text: (tokens) => tokens.map((token) => VOCAB[token] ?? "").join(""),
    rewind: async () => {},
    append: async () => {},
    run: async ({ onTokens }) => {
      const tokens = answers.shift();
      onTokens(tokens);
      return { tokens, done: DONE.ended, sent: tokens.length, ms: 1, slots: [] };
    },
  };
  const plan = { n: 5, kind: "speech", who: WHO, seed: 1, checked: false };
  const feed = { emit: (event) => events.push(event), emitLive: () => {} };
  return { events, drawn: drawLine({ feed, session, plan, prompt: [1], replyStart: 9, recent, cosigners: [], lane: true }) };
}

test("a line is kept up to its closing quote, and shown as it is written", async () => {
  const { events, drawn } = drawing([[0, 1, 2, 3, 4]]);
  const { line, kept, dropped } = await drawn;
  assert.deepEqual({ line, kept, dropped }, { line: "Look at the kite!", kept: 4, dropped: [] });
  assert.equal(events.map((event) => event.text).join(""), "Look at the kite!");
});

test("a turn fails on a token the model doesn't have, and tells no line without it", async () => {
  const { events, drawn } = drawing([[0, 1, 99, 3]]);
  await assert.rejects(drawn);
  assert.deepEqual(events, []);
});
