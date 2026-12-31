import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { Holders } from "../../../wallet-gate/index.ts";
import { Lending } from "../lending.ts";
import { LINKS_FILE, STANDING_FILE, INVITED_FILE, REQUESTS_FILE } from "../node-files.ts";
import { gateKey } from "../gate.ts";

test("looking at a wallet's machines does not start that wallet's test day", async () => {
  const wallet = Keypair.generate().publicKey.toBase58();
  const machine = Keypair.generate().publicKey.toBase58();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lending-day-"));
  fs.writeFileSync(path.join(dir, LINKS_FILE), JSON.stringify({ [machine]: { wallet, at: 1, letIn: false } }));
  fs.writeFileSync(path.join(dir, INVITED_FILE), JSON.stringify({ keys: [], lastChangeAt: 0 }));
  fs.writeFileSync(path.join(dir, REQUESTS_FILE), JSON.stringify({}));
  fs.writeFileSync(path.join(dir, STANDING_FILE), JSON.stringify({}));
  const seenFile = path.join(dir, "wallets-seen.txt");
  const holders = new Holders({ site: "https://neuronnetwork.dev", balance: async () => 10n ** 9n, chain: "c", testDay: { ms: 86_400_000, minWhole: 1 }, seenFile });
  const l = new Lending({ site: "https://neuronnetwork.dev", dataDir: dir, first: [], chances: 3, holders, access: { of: () => "gated" }, chain: () => "c", key: Keypair.generate(), log: () => {} });
  await l.passing();
  const rows = l.mine(wallet);
  assert.equal(rows.length, 1);
  assert.equal("testDay" in (await holders.holding(wallet, 0)), false);
  assert.equal(fs.existsSync(seenFile), false);
});

test("the gate key comes from its file or from LANE_GATE_KEY, never both, and must be a keypair", () => {
  const key = Keypair.generate();
  const json = JSON.stringify(Array.from(key.secretKey));
  const read = (p: string) => (p === "gate.json" ? json : "");
  assert.equal(gateKey({ LANE_GATE_KEY_FILE: "gate.json" }, read)?.publicKey.toBase58(), key.publicKey.toBase58());
  assert.equal(gateKey({ LANE_GATE_KEY: json })?.publicKey.toBase58(), key.publicKey.toBase58());
  assert.equal(gateKey({}), null);
  assert.throws(() => gateKey({ LANE_GATE_KEY_FILE: "gate.json", LANE_GATE_KEY: json }, read), /not both/);
  assert.throws(() => gateKey({ LANE_GATE_KEY: "not json" }), /64 numbers/);
  assert.throws(() => gateKey({ LANE_GATE_KEY: "[1,2,3]" }), /64 numbers/);
});
