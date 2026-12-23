"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Keypair } = require("@solana/web3.js");
const { ed25519 } = require("@noble/curves/ed25519");
const { Lending, lendingRoute, LINKS_FILE } = require("./lending.ts");
const { WORK } = require("../sync/work-calls.ts");
const { STANDING_FILE, INVITED_FILE, REQUESTS_FILE } = require("./writers.ts");

const CHAIN = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";

function lending(links = {}, now = () => 1_800_000_000_000) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lending-routes-"));
  fs.writeFileSync(path.join(dir, LINKS_FILE), JSON.stringify(links));
  fs.writeFileSync(path.join(dir, INVITED_FILE), JSON.stringify({ keys: [], lastChangeAt: 0 }));
  fs.writeFileSync(path.join(dir, REQUESTS_FILE), JSON.stringify({}));
  fs.writeFileSync(path.join(dir, STANDING_FILE), JSON.stringify({}));
  return new Lending({ dataDir: dir, first: [], chances: 3, holders: { holding: async () => ({ ok: true }) }, access: { of: () => "gated" }, chain: () => CHAIN, key: Keypair.generate(), now, log: () => {} });
}

const ask = (l, route, params, allowed = () => true) => lendingRoute({ lending: l, path: route, query: new URLSearchParams(params), allowed });
const sign = (wallet, message) => Buffer.from(ed25519.sign(Buffer.from(message), wallet.secretKey.slice(0, 32)));
const holds = (signature, message, wallet) => ed25519.verify(signature, Buffer.from(message), wallet.publicKey.toBytes());

test("the words a wallet is given to sign are for that wallet and that machine, and only that wallet's signature of them counts", async () => {
  const [wallet, thief, machine, other] = [Keypair.generate(), Keypair.generate(), Keypair.generate(), Keypair.generate()];
  const l = lending();
  const given = await ask(l, "/feed/operators/link", { wallet: wallet.publicKey.toBase58(), machine: machine.publicKey.toBase58() });
  assert.equal(given.status, 200);
  assert.match(given.body.message, new RegExp(`Wallet: ${wallet.publicKey.toBase58()}\\nMachine: ${machine.publicKey.toBase58()}\\nChain: ${CHAIN}\\n`));
  assert.ok(holds(sign(wallet, given.body.message), given.body.message, wallet));
  assert.ok(!holds(sign(thief, given.body.message), given.body.message, wallet), "another wallet's signature is not the wallet's");
  const forOther = await ask(l, "/feed/operators/link", { wallet: wallet.publicKey.toBase58(), machine: other.publicKey.toBase58() });
  assert.ok(!holds(sign(wallet, given.body.message), forOther.body.message, wallet), "a signature for one machine is no signature for another");
});

test("a link asked for later is made at a later time, so an older one can't stand in for it", async () => {
  let at = 1_800_000_000_000;
  const l = lending({}, () => at);
  const params = { wallet: Keypair.generate().publicKey.toBase58(), machine: Keypair.generate().publicKey.toBase58() };
  const first = await ask(l, "/feed/operators/link", params);
  at += 5000;
  const second = await ask(l, "/feed/operators/link", params);
  assert.equal(second.body.at - first.body.at, 5);
  assert.notEqual(second.body.message, first.body.message);
});

test("an address that isn't one is turned away with the reason", async () => {
  const l = lending();
  const good = Keypair.generate().publicKey.toBase58();
  assert.deepEqual((await ask(l, "/feed/operators/link", { wallet: "nope", machine: good })).status, 400);
  assert.deepEqual((await ask(l, "/feed/operators/link", { wallet: good, machine: "nope" })).status, 400);
  assert.deepEqual((await ask(l, "/feed/operators/link", {})).status, 400);
  assert.equal((await ask(l, "/feed/operators/mine", { wallet: "nope" })).status, 400);
  assert.equal((await ask(l, "/feed/operators/mine", {})).status, 400);
});

test("where lending is closed both routes say so, and a caller over its allowance is slowed", async () => {
  const good = Keypair.generate().publicKey.toBase58();
  for (const route of ["/feed/operators/link", "/feed/operators/mine"]) {
    assert.equal((await ask(null, route, { wallet: good, machine: good })).status, 404);
    assert.equal((await ask(lending(), route, { wallet: good, machine: good }, () => false)).status, 429);
  }
});

test("the machines of a wallet are listed with their status, and only that wallet's", async () => {
  const [wallet, other, m1, m2] = [Keypair.generate(), Keypair.generate(), Keypair.generate(), Keypair.generate()];
  const l = lending({ [m1.publicKey.toBase58()]: { wallet: wallet.publicKey.toBase58(), at: 1, letIn: false }, [m2.publicKey.toBase58()]: { wallet: other.publicKey.toBase58(), at: 1, letIn: false } });
  const said = await ask(l, "/feed/operators/mine", { wallet: wallet.publicKey.toBase58() });
  assert.equal(said.status, 200);
  assert.deepEqual(said.body.machines, [{ key: m1.publicKey.toBase58(), status: "waiting for its card check", written: 0, wrong: 0 }]);
});

test("a path that isn't one of these is not answered", async () => {
  assert.equal(await ask(lending(), "/feed/operators/status", {}), null);
  assert.equal(await ask(lending(), "/feed/operators/link/x", {}), null);
});

test("the team's call to let a blocked wallet lend again is passed on like its other calls", () => {
  assert.ok(WORK.test("/sync/work/unblock"));
});
