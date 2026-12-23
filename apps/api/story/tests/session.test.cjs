"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { DONE } = require("../../../../packages/lane-client/lane.cjs");
const { address } = require("./fixtures/world.ts");
const { reattach } = require("../session.ts");

function attached(tokens) {
  const session = { closed: 0, read: async () => ({ tokens, done: DONE.ended, nPrompt: 0 }), close: async () => { session.closed += 1; } };
  return { session, back: (systemIds) => reattach({ attach: async () => session }, { llm: {}, model: {} }, address().toBase58(), systemIds) };
}

test("a session that starts with the story's setup is used again", async () => {
  const { session, back } = attached([1, 2, 3, 9]);
  assert.equal(await back([1, 2, 3]), session);
  assert.equal(session.closed, 0);
});

test("a session with another setup, or a shorter one, is closed and not used", async () => {
  for (const tokens of [[1, 5, 3, 9], [1, 2]]) {
    const { session, back } = attached(tokens);
    assert.equal(await back([1, 2, 3]), null);
    assert.equal(session.closed, 1);
  }
});
