// node --test llm/lane-start.test.cjs
//
// The settings the driver gives the node to start the model lane on a chain that runs without it.
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const { laneUpgrade } = require("./chain.cjs");

test("a kept chain takes the lane on from the slot asked for, and from its next block without one", () => {
  assert.deepStrictEqual(laneUpgrade(null), {});
  assert.deepStrictEqual(laneUpgrade({ gpu: false }), { model_lane: true });
  assert.deepStrictEqual(laneUpgrade({ from: 5000000 }), { model_lane: true, model_lane_from: 5000000 });
});
