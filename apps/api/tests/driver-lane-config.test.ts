import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { runDriver, skipWithout, CHAT_MODEL, CHAT_DRIVER_NEEDS } from "./driver-start.ts";
import type { Settings } from "./driver-start.ts";

const [, ...needs] = CHAT_DRIVER_NEEDS;

async function configTheDriverWrites(t: TestContext, settings: Settings) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-lane-config-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const fakeNode = path.join(dir, "neuron-node");
  fs.writeFileSync(fakeNode, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const work = path.join(dir, "work");
  const driver = runDriver(["--lane", "--model", CHAT_MODEL, "--port", "0"], { ...settings, NEURON_NODE_BIN: fakeNode, TERMINAL_WORK: work });
  await driver.exited;
  const read = (file: string) => JSON.parse(fs.readFileSync(path.join(work, file), "utf8"));
  return { config: read("config.json"), storyKey: Keypair.fromSecretKey(Uint8Array.from(read("payer.json"))).publicKey.toBase58() };
}

test("an invite key and LANE_FROM_SLOT set together give the node both, and the story stays on the node's own cards", { skip: skipWithout(...needs), timeout: 40_000 }, async (t) => {
  const inviteKey = Keypair.generate().publicKey.toBase58();

  const { config, storyKey } = await configTheDriverWrites(t, { LANE_INVITE_KEY: inviteKey, LANE_FROM_SLOT: "5000000" });

  assert.equal(config.upgrades.model_lane, true);
  assert.equal(config.upgrades.model_lane_from, 5000000);
  assert.deepEqual(config.lane.outside, { keys: [], write_here: true, invite_key: inviteKey, keep_owners: [storyKey] });
});

test("LANE_BIGGER_MODELS and LANE_BIGGER_MODELS_FROM give the node bigger models from that slot", { skip: skipWithout(...needs), timeout: 40_000 }, async (t) => {
  const { config } = await configTheDriverWrites(t, { LANE_BIGGER_MODELS: "1", LANE_BIGGER_MODELS_FROM: "5000000" });

  assert.deepEqual([config.upgrades.model_lane, config.upgrades.bigger_models, config.upgrades.bigger_models_from], [true, true, 5000000]);
});
