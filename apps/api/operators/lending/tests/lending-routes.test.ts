import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import type { Allowed } from "../../../http/index.ts";
import { served } from "../../tests/fixtures/served.ts";
import { Lending } from "../lending.ts";
import { LINKS_FILE, STANDING_FILE, INVITED_FILE, REQUESTS_FILE } from "../node-files.ts";

const CHAIN = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";

function lending(links: object = {}, now = () => 1_800_000_000_000) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lending-routes-"));
  fs.writeFileSync(path.join(dir, LINKS_FILE), JSON.stringify(links));
  fs.writeFileSync(path.join(dir, INVITED_FILE), JSON.stringify({ keys: [], lastChangeAt: 0 }));
  fs.writeFileSync(path.join(dir, REQUESTS_FILE), JSON.stringify({}));
  fs.writeFileSync(path.join(dir, STANDING_FILE), JSON.stringify({}));
  return new Lending({ site: "https://neuronnetwork.dev", dataDir: dir, first: [], chances: 3, holders: { holding: async () => ({ ok: true }) }, access: { of: () => "gated" }, chain: () => CHAIN, key: Keypair.generate(), now, log: () => {} });
}

const ask = async (t: TestContext, l: Lending | null, route: string, params: Record<string, string>, allowed: Allowed = () => true) => (await served(t, { lending: l, allowed })).ask("GET", `${route}?${new URLSearchParams(params)}`);
const sign = (wallet: Keypair, message: string) => Buffer.from(ed25519.sign(Buffer.from(message), wallet.secretKey.slice(0, 32)));
const holds = (signature: Uint8Array, message: string, wallet: Keypair) => ed25519.verify(signature, Buffer.from(message), wallet.publicKey.toBytes());

test("the words a wallet is given to sign are for that wallet and that machine, and only that wallet's signature of them counts", async (t) => {
  const [wallet, thief, machine, other] = [Keypair.generate(), Keypair.generate(), Keypair.generate(), Keypair.generate()];
  const l = lending();
  const given = await ask(t, l, "/feed/operators/link", { wallet: wallet.publicKey.toBase58(), machine: machine.publicKey.toBase58() });
  assert.equal(given.status, 200);
  assert.match(given.body.sign, new RegExp(`\\n${wallet.publicKey.toBase58()}\\n\\nLink machine ${machine.publicKey.toBase58()} to my wallet\\.`));
  assert.ok(holds(sign(wallet, given.body.sign), given.body.sign, wallet));
  assert.ok(!holds(sign(thief, given.body.sign), given.body.sign, wallet), "another wallet's signature is not the wallet's");
  const forOther = await ask(t, l, "/feed/operators/link", { wallet: wallet.publicKey.toBase58(), machine: other.publicKey.toBase58() });
  assert.ok(!holds(sign(wallet, given.body.sign), forOther.body.sign, wallet), "a signature for one machine is no signature for another");
});

test("a link asked for later is made at a later time, so an older one can't stand in for it", async (t) => {
  let at = 1_800_000_000_000;
  const l = lending({}, () => at);
  const params = { wallet: Keypair.generate().publicKey.toBase58(), machine: Keypair.generate().publicKey.toBase58() };
  const first = await ask(t, l, "/feed/operators/link", params);
  at += 5000;
  const second = await ask(t, l, "/feed/operators/link", params);
  assert.deepEqual([first.body.signIn.issuedAt, second.body.signIn.issuedAt], ["2027-01-15T08:00:00.000Z", "2027-01-15T08:00:05.000Z"]);
  assert.notEqual(second.body.sign, first.body.sign);
});

test("an address that isn't one is turned away with the reason", async (t) => {
  const l = lending();
  const good = Keypair.generate().publicKey.toBase58();
  assert.deepEqual((await ask(t, l, "/feed/operators/link", { wallet: "nope", machine: good })).status, 400);
  assert.deepEqual((await ask(t, l, "/feed/operators/link", { wallet: good, machine: "nope" })).status, 400);
  assert.deepEqual((await ask(t, l, "/feed/operators/link", {})).status, 400);
  assert.equal((await ask(t, l, "/feed/operators/mine", { wallet: "nope" })).status, 400);
  assert.equal((await ask(t, l, "/feed/operators/mine", {})).status, 400);
});

test("where lending is closed both routes say so, and a caller over its allowance is slowed", async (t) => {
  const good = Keypair.generate().publicKey.toBase58();
  for (const route of ["/feed/operators/link", "/feed/operators/mine"]) {
    assert.equal((await ask(t, null, route, { wallet: good, machine: good })).status, 404);
    assert.equal((await ask(t, lending(), route, { wallet: good, machine: good }, () => false)).status, 429);
  }
});

test("the machines of a wallet are listed with their status, and only that wallet's", async (t) => {
  const [wallet, other, m1, m2] = [Keypair.generate(), Keypair.generate(), Keypair.generate(), Keypair.generate()];
  const l = lending({ [m1.publicKey.toBase58()]: { wallet: wallet.publicKey.toBase58(), at: 1, letIn: false }, [m2.publicKey.toBase58()]: { wallet: other.publicKey.toBase58(), at: 1, letIn: false } });
  const said = await ask(t, l, "/feed/operators/mine", { wallet: wallet.publicKey.toBase58() });
  assert.equal(said.status, 200);
  assert.deepEqual(said.body.machines, [{ key: m1.publicKey.toBase58(), status: "waiting for its card check", written: 0, wrong: 0 }]);
});
