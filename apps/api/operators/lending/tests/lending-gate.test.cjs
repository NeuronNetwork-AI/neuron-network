"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Keypair } = require("@solana/web3.js");
const { Holders } = require("../../../wallet-gate/index.ts");
const { Lending, linkMessage } = require("../lending.ts");
const { LINKS_FILE, STANDING_FILE, INVITED_FILE, REQUESTS_FILE } = require("../node-files.ts");
const { gateKey } = require("../gate.ts");

test("the page's words are the bytes the node's link_message makes for the same inputs", () => {
  const said = linkMessage({ wallet: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU", machine: "11111111111111111111111111111112", chain: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d", at: 1_800_000_000 });
  assert.equal(
    said,
    "Neuron Network: link a machine to my wallet\n\nWallet: 7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU\nMachine: 11111111111111111111111111111112\nChain: 5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d\nTime: 1800000000\n\nSigning this costs nothing and moves no funds. It says this wallet owns that machine.",
  );
});

test("looking at a wallet's machines does not start that wallet's test day", async () => {
  const wallet = Keypair.generate().publicKey.toBase58();
  const machine = Keypair.generate().publicKey.toBase58();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lending-day-"));
  fs.writeFileSync(path.join(dir, LINKS_FILE), JSON.stringify({ [machine]: { wallet, at: 1, letIn: false } }));
  fs.writeFileSync(path.join(dir, INVITED_FILE), JSON.stringify({ keys: [], lastChangeAt: 0 }));
  fs.writeFileSync(path.join(dir, REQUESTS_FILE), JSON.stringify({}));
  fs.writeFileSync(path.join(dir, STANDING_FILE), JSON.stringify({}));
  const seenFile = path.join(dir, "wallets-seen.txt");
  const holders = new Holders({ balance: async () => 10n ** 9n, chain: "c", testDay: { ms: 86_400_000, minWhole: 1 }, seenFile });
  const l = new Lending({ dataDir: dir, first: [], chances: 3, holders, access: { of: () => "gated" }, chain: () => "c", key: Keypair.generate(), log: () => {} });
  const rows = await l.mine(wallet);
  assert.equal(rows.length, 1);
  assert.equal("testDay" in (await holders.holding(wallet, 0)), false);
  assert.equal(fs.existsSync(seenFile), false);
});

test("the gate key comes from its file or from LANE_GATE_KEY, never both, and must be a keypair", () => {
  const key = Keypair.generate();
  const json = JSON.stringify(Array.from(key.secretKey));
  const read = (p) => (p === "gate.json" ? json : "");
  assert.equal(gateKey({ LANE_GATE_KEY_FILE: "gate.json" }, read).publicKey.toBase58(), key.publicKey.toBase58());
  assert.equal(gateKey({ LANE_GATE_KEY: json }).publicKey.toBase58(), key.publicKey.toBase58());
  assert.equal(gateKey({}), null);
  assert.throws(() => gateKey({ LANE_GATE_KEY_FILE: "gate.json", LANE_GATE_KEY: json }, read), /not both/);
  assert.throws(() => gateKey({ LANE_GATE_KEY: "not json" }), /64 numbers/);
  assert.throws(() => gateKey({ LANE_GATE_KEY: "[1,2,3]" }), /64 numbers/);
});
