"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { runDriver } = require("./driver-start.cjs");

async function refusal(t, settings, args = []) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-settings-"));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const driver = runDriver(["--port", "0", ...args], { TERMINAL_WORK: work, NEURON_NODE_BIN: path.join(work, "no-node"), ...settings });
  t.after(() => driver.child.kill("SIGKILL"));
  const code = await driver.exited;
  const message = driver.output.text.split("\n").find((line) => /^(\w*Error): /.test(line)) || driver.output.text;
  return { code, message };
}

const REFUSED = [
  ["a lane start slot of zero", { LANE_FROM_SLOT: "0" }, /LANE_FROM_SLOT is the block the lane starts at/],
  ["a lane start slot that isn't a number", { LANE_FROM_SLOT: "soon" }, /LANE_FROM_SLOT is the block the lane starts at.*not soon/],
  ["a longest answer of zero words", { LANE_MAX_POSITIONS: "0" }, /LANE_MAX_POSITIONS is how many words/],
  ["a longest answer one past 1,048,576", { LANE_MAX_POSITIONS: "1048577" }, /LANE_MAX_POSITIONS is how many words/],
  ["a longest answer that isn't a whole number", { LANE_MAX_POSITIONS: "4096.5" }, /LANE_MAX_POSITIONS is how many words/],
  ["an operator's key that isn't a key", { LANE_OPERATORS: "someone" }, /LANE_OPERATORS lists operators' keys, and "someone" isn't a key/],
  ["leaving every answer to machines with none let in", { LANE_WRITE_HERE: "0" }, /LANE_WRITE_HERE=0 .*neither LANE_OPERATORS nor LANE_INVITE_KEY/],
  ["less than a second between the gate's words", { LANE_GATE_SECONDS: "0.9" }, /LANE_GATE_SECONDS is how often .*from 1 to 120, not 0\.9/],
  ["more than 120 seconds between the gate's words", { LANE_GATE_SECONDS: "121" }, /LANE_GATE_SECONDS is how often .*from 1 to 120, not 121/],
  ["a time between the gate's words that isn't a number", { LANE_GATE_SECONDS: "often" }, /LANE_GATE_SECONDS is how often .*not often/],
  ["checkpoints from a chain that isn't kept", { SETTLEMENT_RPC_URL: "http://127.0.0.1:1" }, /SETTLEMENT_RPC_URL needs --keep-chain/],
  ["checkpoints with no key to sign them", { SETTLEMENT_RPC_URL: "http://127.0.0.1:1", TERMINAL_KEEP_CHAIN: "1" }, /SETTLEMENT_RPC_URL is set but not the sequencer's key/],
];
for (const [what, settings, message] of REFUSED) {
  test(`the driver refuses to start with ${what}`, async (t) => {
    const r = await refusal(t, settings);

    assert.equal(r.code, 1);
    assert.match(r.message, message);
  });
}

test("the driver refuses the model lane for a model that can't chat", async (t) => {
  const r = await refusal(t, {}, ["--lane", "--model", "stories260K"]);

  assert.equal(r.code, 1);
  assert.match(r.message, /--lane is for a chat model .*not stories260K/);
});

const NEXT_CHECK = { LANE_WRITE_HERE: "0" };
const ACCEPTED = [
  ["a longest answer of exactly 1,048,576 words", { LANE_MAX_POSITIONS: "1048576" }],
  ["a lane start slot of one", { LANE_FROM_SLOT: "1" }],
];
for (const [what, settings] of ACCEPTED) {
  test(`${what} is accepted, and the start goes on to the next setting`, async (t) => {
    const r = await refusal(t, { ...settings, ...NEXT_CHECK });

    assert.match(r.message, /^Error: LANE_WRITE_HERE=0/);
  });
}
