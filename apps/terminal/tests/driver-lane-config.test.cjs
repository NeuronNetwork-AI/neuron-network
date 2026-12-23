"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Keypair } = require("@solana/web3.js");
const { runDriver, skipWithout, CHAT_MODEL, CHAT_DRIVER_NEEDS } = require("./driver-start.cjs");

const [, ...needs] = CHAT_DRIVER_NEEDS;

async function configTheDriverWrites(t, settings) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-lane-config-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const fakeNode = path.join(dir, "neuron-node");
  fs.writeFileSync(fakeNode, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const work = path.join(dir, "work");
  const driver = runDriver(["--lane", "--model", CHAT_MODEL, "--port", "0"], { ...settings, NEURON_NODE_BIN: fakeNode, TERMINAL_WORK: work });
  await driver.exited;
  const read = (file) => JSON.parse(fs.readFileSync(path.join(work, file), "utf8"));
  return { config: read("config.json"), storyKey: Keypair.fromSecretKey(Uint8Array.from(read("payer.json"))).publicKey.toBase58() };
}

test("an invite key and LANE_FROM_SLOT set together give the node both, and the story stays on the node's own cards", { skip: skipWithout(...needs), timeout: 40_000 }, async (t) => {
  const inviteKey = Keypair.generate().publicKey.toBase58();

  const { config, storyKey } = await configTheDriverWrites(t, { LANE_INVITE_KEY: inviteKey, LANE_FROM_SLOT: "5000000" });

  assert.equal(config.upgrades.model_lane, true);
  assert.equal(config.upgrades.model_lane_from, 5000000);
  assert.deepEqual(config.lane.outside, { keys: [], write_here: true, invite_key: inviteKey, keep_owners: [storyKey] });
});
