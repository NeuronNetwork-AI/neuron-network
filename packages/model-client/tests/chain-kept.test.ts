import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { NodeSettlement } from "../chain.ts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-kept-chain-"));
const node = path.join(dir, "neuron-node");
fs.writeFileSync(node, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
const programSo = path.join(dir, "program.so");
fs.writeFileSync(programSo, "");
process.env.NEURON_NODE_BIN = node;
const { startLocalNode } = await import("../chain.ts");
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const SHA256_OF_NOTHING = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const settlement: NodeSettlement = { solana_rpc_url: "http://127.0.0.1:1", chain_id: 1, sequencer_keypair: "sequencer.json", every_blocks: 150 };
const posixOnly = { timeout: 20_000, skip: process.platform === "win32" };

async function madeChain(): Promise<string> {
  const work = path.join(fs.mkdtempSync(path.join(dir, "at-")), "chain");
  await startLocalNode({ work, programSo, keep: true }).catch(() => {});
  fs.mkdirSync(path.join(work, "data"));
  fs.writeFileSync(path.join(work, "data", "genesis.json"), JSON.stringify({ programs: [{ sha256: SHA256_OF_NOTHING }], models: [] }));
  return work;
}
const filesIn = (work: string): Record<string, string> =>
  Object.fromEntries(["payer.json", "faucet.json", "chain.json", "data/genesis.json"].filter((name) => fs.existsSync(path.join(work, name))).map((name) => [name, fs.readFileSync(path.join(work, name), "utf8")]));

test("a chain that reports to Solana is never begun by itself where there is none", posixOnly, async () => {
  const work = path.join(dir, "an-empty-disk", "chain");

  await assert.rejects(startLocalNode({ work, programSo, keep: true, settlement }), /can't carry on: chain\.json or data\/genesis\.json is missing/);

  assert.equal(fs.existsSync(work), false);
});

for (const lost of ["chain.json", "data/genesis.json"]) {
  test(`a chain that reports to Solana and lost ${lost} stops the start, and keeps its keys`, posixOnly, async () => {
    const work = await madeChain();
    fs.rmSync(path.join(work, lost));
    const before = filesIn(work);

    await assert.rejects(startLocalNode({ work, programSo, keep: true, settlement }), /is missing/);

    assert.equal(Object.keys(before).length, 3);
    assert.deepEqual(filesIn(work), before);
  });
}

test("a chain that reports to Solana is not deleted by a start that wasn't told to keep it", posixOnly, async () => {
  const work = await madeChain();
  const before = filesIn(work);

  await assert.rejects(startLocalNode({ work, programSo, settlement }), /can't carry on: a new chain each run/);

  assert.deepEqual(filesIn(work), before);
});

test("a chain that is whole carries on with its keys when it starts to report to Solana", posixOnly, async () => {
  const work = await madeChain();
  const before = filesIn(work);

  await assert.rejects(startLocalNode({ work, programSo, keep: true, settlement }), (error: Error) => !error.message.includes("can't carry on"));

  assert.deepEqual(filesIn(work), before);
  assert.equal(JSON.parse(fs.readFileSync(path.join(work, "config.json"), "utf8")).settlement.chain_id, 1);
});

test("a site that doesn't report to Solana still begins its chain by itself", posixOnly, async () => {
  const work = path.join(fs.mkdtempSync(path.join(dir, "at-")), "chain");

  await startLocalNode({ work, programSo, keep: true }).catch(() => {});

  assert.deepEqual(Object.keys(filesIn(work)), ["payer.json", "faucet.json", "chain.json"]);
});
