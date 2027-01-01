// node --test packages/model-client/tests/lane-start.test.ts
//
// The settings the driver gives the node to start the model lane on a chain that runs without it.
import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import type { NodeLane } from "../chain.ts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-lane-start-"));
const fakeNode = path.join(dir, "neuron-node");
fs.writeFileSync(fakeNode, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
const fakeProgram = path.join(dir, "program.so");
fs.writeFileSync(fakeProgram, "");
process.env.NEURON_NODE_BIN = fakeNode;
const { laneUpgrade, laneSlot, startLocalNode } = await import("../chain.ts");

async function configFor(lane: NodeLane) {
  const work = fs.mkdtempSync(path.join(dir, "work-"));
  await startLocalNode({ work, programSo: fakeProgram, lane }).catch(() => {});
  return JSON.parse(fs.readFileSync(path.join(work, "config.json"), "utf8"));
}

test("a kept chain takes the lane on from the slot asked for, and from its next block without one", () => {
  assert.deepStrictEqual(laneUpgrade(null), {});
  assert.deepStrictEqual(laneUpgrade({ gpu: false }), { model_lane: true });
  assert.deepStrictEqual(laneUpgrade({ from: null }), { model_lane: true });
  assert.deepStrictEqual(laneUpgrade({ from: 5000000 }), { model_lane: true, model_lane_from: 5000000 });
});

test("bigger models are asked for with the lane, from the slot given or from the next block", () => {
  assert.deepStrictEqual(laneUpgrade({ biggerModels: null }), { model_lane: true });
  assert.deepStrictEqual(laneUpgrade({ biggerModels: { from: null } }), { model_lane: true, bigger_models: true });
  assert.deepStrictEqual(laneUpgrade({ from: 7, biggerModels: { from: 5000000 } }), { model_lane: true, model_lane_from: 7, bigger_models: true, bigger_models_from: 5000000 });
});

test("the config the driver writes names the slot the lane starts at, and no slot when none is asked for", async () => {
  assert.strictEqual((await configFor({ from: 5000000 })).upgrades.model_lane_from, 5000000);
  const without = (await configFor({ from: null })).upgrades;
  assert.strictEqual(without.model_lane, true);
  assert.ok(!("model_lane_from" in without));
  assert.deepStrictEqual((await configFor({ biggerModels: { from: 5000000 } })).upgrades, { model_lane: true, bigger_models: true, bigger_models_from: 5000000 });
});

test("the story's key is kept on the node's own cards when asked, and nothing is kept otherwise", async () => {
  const work = fs.mkdtempSync(path.join(dir, "work-"));
  await startLocalNode({ work, programSo: fakeProgram, lane: { operators: { keys: [], keepPayer: true } } }).catch(() => {});
  const config = JSON.parse(fs.readFileSync(path.join(work, "config.json"), "utf8"));
  const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(work, "payer.json"), "utf8"))));
  assert.deepStrictEqual(config.lane.outside.keep_owners, [payer.publicKey.toBase58()]);
  assert.ok(!("keep_owners" in (await configFor({ operators: { keys: [] } })).lane.outside));
});

test("LANE_FROM_SLOT is a whole number of 1 or more, or nothing", () => {
  assert.strictEqual(laneSlot(undefined), null);
  assert.strictEqual(laneSlot(""), null);
  assert.strictEqual(laneSlot("5000000"), 5000000);
  for (const bad of ["0", "-5", "abc", "1.5", "1e400", "12 "]) assert.throws(() => laneSlot(bad), /LANE_FROM_SLOT/, bad);
});

test("the node is told the site links are signed on only when it is given one", async () => {
  const site = "https://neuronnetwork.dev";

  assert.equal((await configFor({ operators: { keys: [], site } })).lane.outside.site, site);
  assert.ok(!("site" in (await configFor({ operators: { keys: [], site: null } })).lane.outside));
});

test("the node is told which added models it runs only when it is given a list", async () => {
  const models = ["9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin"];

  assert.deepEqual((await configFor({ models })).lane.models, models);
  assert.deepEqual((await configFor({ models: [] })).lane.models, []);
  assert.ok(!("models" in (await configFor({ gpu: true, models: null })).lane));
});

test("the node is told the oldest version that gets work only when there is one", async () => {
  const oldest = "0.2.0 from 2027-01-15";

  assert.equal((await configFor({ oldest })).lane.oldest, oldest);
  assert.ok(!("oldest" in (await configFor({ gpu: true, oldest: null })).lane));
});
