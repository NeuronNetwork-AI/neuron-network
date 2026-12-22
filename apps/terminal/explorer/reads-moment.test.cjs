"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Reads } = require("./reads.cjs");

function reads(answer = (call) => ({ id: call.id, result: 7 })) {
  const clock = { t: 0 };
  const asked = [];
  const memory = new Reads({
    ask: async (calls) => {
      asked.push(calls.length);
      return calls.map(answer);
    },
    node: () => "node",
    info: () => ({ model: "model" }),
    now: () => clock.t,
  });
  return { memory, clock, asked };
}
const slot = [["getSlot", []]];

test("an ordinary answer is still remembered just under a second later", async () => {
  const { memory, clock, asked } = reads();
  await memory.answer(slot);

  clock.t = 999;
  await memory.answer(slot);

  assert.equal(asked.length, 1);
});

test("an ordinary answer is asked for again a second later", async () => {
  const { memory, clock, asked } = reads();
  await memory.answer(slot);

  clock.t = 1000;
  await memory.answer(slot);

  assert.equal(asked.length, 2);
});

test("a call the node gives no answer to is an error, and is asked again", async () => {
  const { memory, asked } = reads(() => undefined);

  const first = await memory.answer(slot);
  await memory.answer(slot);

  assert.deepEqual(first, [{ error: { code: -32603, message: "No answer" } }]);
  assert.equal(asked.length, 2);
});
