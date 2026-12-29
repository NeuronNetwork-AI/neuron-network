import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { Keypair } from "@solana/web3.js";
import { lendersWho } from "../../tests/fixtures/lenders.ts";
import { Lending } from "../../index.ts";

const EVERY_MS = 30_000;
const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

async function telling(t: TestContext, urls: string[]) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-telling-"));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const key = Keypair.fromSeed(new Uint8Array(32).fill(5));
  const told: string[] = [];
  const said: string[] = [];
  const answer = async (url: string) => {
    told.push(url);
    return { ok: true, status: 200 };
  };
  const holders = lendersWho(() => false);
  const access = { of: () => "gated" };
  t.mock.timers.enable({ apis: ["setInterval"] });
  const lending = new Lending({ site: "https://neuronnetwork.dev", dataDir, first: [], chances: 3, holders, access, chain: () => "genesis", key, log: (line: string) => said.push(line), fetch: answer });
  lending.keepTelling({ nodeUrl: () => urls[Math.min(told.length, urls.length - 1)] ?? "", everyMs: EVERY_MS });
  for (let i = 0; i < 20; i++) await settled();
  return { key, told, said };
}

test("the node is told at once which linked wallets pass, and the log says who tells it and how often", async (t) => {
  const { key, told, said } = await telling(t, ["http://node.test"]);

  assert.deepEqual(told, ["http://node.test/sync/work/gate"]);
  assert.deepEqual(said, [`lending: ${key.publicKey.toBase58()} tells the node every 30 seconds which linked wallets pass the gate`]);
});

test("the node is told again each time, at the address it has by then", async (t) => {
  const { told } = await telling(t, ["http://node.test/1", "http://node.test/2"]);

  t.mock.timers.tick(EVERY_MS - 1);
  for (let i = 0; i < 20; i++) await settled();
  assert.equal(told.length, 1);
  t.mock.timers.tick(1);
  for (let i = 0; i < 20; i++) await settled();

  assert.deepEqual(told, ["http://node.test/1/sync/work/gate", "http://node.test/2/sync/work/gate"]);
});
