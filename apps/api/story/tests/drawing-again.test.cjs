"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { DONE } = require("../../../../packages/lane-client/lane.cjs");
const { CHAT_MAX_NEW, drawLine } = require("../drawing.ts");

const KEYS = ["ben's key"];
const bytesOf = (text) => [...Buffer.from(text)];

function drawing(answers, { checked = false } = {}) {
  const [did, shown, live] = [[], [], []];
  const session = {
    model: { vocab: Array.from({ length: 256 }, (_, i) => Buffer.from([i])) },
    text: (tokens) => Buffer.from(tokens).toString(),
    rewind: async (to) => did.push(["rewind", to]),
    append: async (...given) => did.push(["append", ...given]),
    run: async ({ onTokens, onProgress }) => {
      const tokens = bytesOf(answers.shift());
      for (const token of tokens) onTokens([token]);
      for (const sent of [1, 2, 3]) onProgress({ sent, writing: true });
      return { tokens, done: DONE.ended, sent: 3, ms: 1, slots: [] };
    },
  };
  const feed = { emit: (event) => shown.push(event), emitLive: (event) => live.push(event) };
  const plan = { n: 5, kind: "speech", who: { id: "ben", name: "Ben" }, seed: 1, checked };
  return { did, shown, live, drawn: drawLine({ feed, session, plan, prompt: [7, 8, 9], replyStart: 40, recent: [], cosigners: KEYS, lane: false }) };
}

test("a line drawn again starts from the same place, signed by the same character", async () => {
  const { did, drawn } = drawing(["Nobody speaks", '"Hello there!"']);
  const { line, steps, dropped } = await drawn;
  assert.deepEqual({ line, steps, dropped }, { line: "Hello there!", steps: 6, dropped: ["empty"] });
  assert.deepEqual(did, [["rewind", 39], ["append", [9], CHAT_MAX_NEW, KEYS]]);
});

test("a letter that arrives in two pieces is shown whole", async () => {
  const { shown, drawn } = drawing(['"The café! Yes!"']);
  await drawn;
  assert.equal(shown.map(({ text }) => text).join(""), "The café! Yes!");
});

test("the friends' own lines are not held to the readers' word list", async () => {
  assert.equal((await drawing(['"Oh shit!"']).drawn).line, "Oh shit!");
  assert.deepEqual((await drawing(Array(3).fill('"Oh shit!"'), { checked: true }).drawn).dropped, ["blocked", "blocked", "blocked"]);
});

test("viewers hear once a second how far a line is", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 5000 });
  const { live, drawn } = drawing(['"Hello there!"']);
  await drawn;
  assert.deepEqual(live, [{ type: "work", n: 5, phase: "writing", txs: 1, again: false, lane: undefined }]);
});
