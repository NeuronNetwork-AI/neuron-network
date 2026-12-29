import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { Holders, NEURON_MINT } from "../index.ts";
import { holdersFor } from "../opening.ts";
import { gatePlan } from "../settings.ts";
import { fakeFetch } from "./fake-fetch.ts";
import { itemAt, notYet } from "./holders-bench.ts";
import type { HoldersOptions, SignedIn } from "../holders.ts";
import type { Fetch } from "../outside.ts";
import type { GatePlan } from "../settings.ts";

const DAY = 24 * 3600_000;
const ONE_NEURON = 1_000_000n;
const PRICE = { usd: 0.0001, decimals: 6 };

function scratch(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gate-edges-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function signIn(holders: Holders, keypair: Keypair): Promise<SignedIn> {
  const message = holders.prepare({ wallet: keypair.publicKey.toBase58() }).sign;
  const signature = Buffer.from(ed25519.sign(Buffer.from(message), keypair.secretKey.slice(0, 32))).toString("base64");
  return holders.signIn({ message, signature }, "1.1.1.1");
}

function gate({ balance = async () => ONE_NEURON, seenFile = null, clock = { t: 0 } }: { balance?: HoldersOptions["balance"]; seenFile?: string | null; clock?: { t: number } } = {}) {
  const holders = new Holders({ site: "https://neuronnetwork.dev", chain: () => "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B", now: () => clock.t, minUsd: 50, testDay: { ms: DAY, minWhole: 1 }, seenFile, limits: { passMs: 7 * DAY }, balance, price: async () => PRICE });
  return { holders, clock };
}

test("at exactly 24 hours the test day is over", async () => {
  const { holders, clock } = gate();
  const { pass } = await signIn(holders, Keypair.generate());

  clock.t = DAY;

  await assert.rejects(holders.check(pass), { code: "none" });
});

test("on the test day, a millionth under 1 NEURON is not enough", async () => {
  const { holders } = gate({ balance: async () => 999_999n });

  await assert.rejects(signIn(holders, Keypair.generate()), { code: "none", message: /holds 0\.999999 NEURON/ });
});

test("a restart during the test day doesn't start the day again", async (t) => {
  const seenFile = path.join(scratch(t), "seen.txt");
  const clock = { t: 1000 };
  const wallet = Keypair.generate();
  await signIn(gate({ seenFile, clock }).holders, wallet);
  clock.t = 1000 + 23 * 3600_000;
  const { holders } = gate({ seenFile, clock });
  const { pass } = await signIn(holders, wallet);

  clock.t = 1000 + DAY;

  await assert.rejects(holders.check(pass), { code: "none" });
});

test("providers named twice in different letter cases count as one", () => {
  assert.match(gatePlan({ HELIUS_API_KEY: "k", GATE_PROVIDERS: "Helius, helius," }).problem ?? "", /two different Solana providers \(GATE_PROVIDERS\), and has 1/);
});

for (const name of ["GATE_MIN_NEURON", "GATE_TEST_DAY_HOURS", "GATE_PRICE_MINUTES"]) {
  test(`${name} of zero is refused by name`, () => {
    assert.throws(() => gatePlan({ [name]: "0" }), new RegExp(`${name} is a number above zero, not 0`));
  });
}

test("a sign-in's own slower read doesn't undo a newer balance a provider told meanwhile", async () => {
  let answer: (amount: bigint) => void = notYet;
  let asked: () => void = notYet;
  const reading = new Promise<void>((r) => (asked = r));
  const { holders, clock } = gate({ balance: () => new Promise((r) => ((answer = r), asked())) });
  const wallet = Keypair.generate();
  clock.t = DAY;
  const signing = signIn(holders, wallet);
  await reading;

  holders.observe(wallet.publicKey.toBase58(), 0n, 500);
  answer(1_000_000n * ONE_NEURON);

  await assert.rejects(signing, { code: "none" });
});

function laggingRpc(wallet: string, slot: number, amount: bigint): Fetch {
  const account = { account: { data: { parsed: { info: { mint: NEURON_MINT, owner: wallet, tokenAmount: { amount: String(amount) } } } } } };
  return fakeFetch(async () => ({ ok: true, json: async () => ({ result: { context: { slot }, value: [account] } }) }));
}

function watchedOverRpc(wallet: string, rpcSlot: number, rpcAmount: bigint): Holders {
  const plan: unknown = { rule: { minUsd: 50, minFrom: null, testDay: false, priceMs: 600_000 }, providers: [{ name: "a", rpc: "http://rpc.invalid" }] };
  return holdersFor(plan as GatePlan, { mint: NEURON_MINT, site: "https://neuronnetwork.dev", chain: () => "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B", price: async () => PRICE, fetch: laggingRpc(wallet, rpcSlot, rpcAmount) });
}

test("the check after an outage doesn't replace a newer balance with one from an older block", async () => {
  const keypair = Keypair.generate();
  const wallet = keypair.publicKey.toBase58();
  const holders = watchedOverRpc(wallet, 400, 1_000_000n * ONE_NEURON);
  await signIn(holders, keypair);
  holders.observe(wallet, 0n, 500);

  await holders.recheck();

  assert.equal(holders.passing(wallet), false);
});

test("a provider's report from an older block doesn't replace a balance the gate read itself", async () => {
  const keypair = Keypair.generate();
  const wallet = keypair.publicKey.toBase58();
  const holders = watchedOverRpc(wallet, 500, 1_000_000n * ONE_NEURON);
  await signIn(holders, keypair);

  holders.observe(wallet, 0n, 400);

  assert.equal(holders.passing(wallet), true);
});

test("a sign-in whose read is from an older block goes by the newer balance", async () => {
  const keypair = Keypair.generate();
  const wallet = keypair.publicKey.toBase58();
  const clock = { t: 0 };
  const { holders } = gate({ clock, balance: async () => ({ amount: 1_000_000n * ONE_NEURON, slot: 400 }) });
  holders.observe(wallet, 0n, 500);

  clock.t = DAY;

  await assert.rejects(signIn(holders, keypair), { code: "none" });
});

test("the check after an outage takes a balance from a provider that doesn't say its block", async () => {
  const keypair = Keypair.generate();
  const wallet = keypair.publicKey.toBase58();
  let amount = 1_000_000n * ONE_NEURON;
  const { holders } = gate({ balance: async () => ({ amount, slot: null }) });
  await signIn(holders, keypair);
  holders.observe(wallet, amount, 500);

  amount = 0n;
  await holders.recheck();

  assert.equal(holders.passing(wallet), false);
});

test("a wallet whose pass outlived a restart is read again by age, since nobody watches it", async (t) => {
  const passesFile = path.join(scratch(t), "passes.json");
  const clock = { t: 0 };
  let amount = ONE_NEURON;
  const restarted = () => new Holders({ site: "https://neuronnetwork.dev", chain: () => "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B", now: () => clock.t, passesFile, balance: async () => amount });
  const { pass } = await signIn(restarted(), Keypair.generate());
  const holders = restarted();
  holders.setWatching(true);
  await holders.check(pass);

  amount = 0n;
  clock.t = 11 * 60_000;

  await assert.rejects(holders.check(pass), { code: "none" });
});

function answeredLater() {
  const calls: { resolve: (amount: bigint) => void; reject: (reason: Error) => void }[] = [];
  const balance = () => new Promise<bigint>((resolve, reject) => calls.push({ resolve, reject }));
  return { calls, balance };
}

test("a check after an outage that gives no block doesn't undo a newer balance told meanwhile", async () => {
  const keypair = Keypair.generate();
  const wallet = keypair.publicKey.toBase58();
  const { calls, balance } = answeredLater();
  const { holders } = gate({ balance });
  const signing = signIn(holders, keypair);
  await new Promise((r) => setImmediate(r));
  itemAt(calls, 0).resolve(ONE_NEURON);
  await signing;
  const checking = holders.recheck();

  holders.observe(wallet, 0n, 500);
  itemAt(calls, 1).resolve(ONE_NEURON);
  await checking;

  assert.equal(holders.passing(wallet), false);
});

test("a lookup that fails goes by a newer balance told meanwhile", async () => {
  const keypair = Keypair.generate();
  const wallet = keypair.publicKey.toBase58();
  const { calls, balance } = answeredLater();
  const { holders, clock } = gate({ balance });
  const signing = signIn(holders, keypair);
  await new Promise((r) => setImmediate(r));
  itemAt(calls, 0).resolve(ONE_NEURON);
  const { pass } = await signing;
  clock.t = 11 * 60_000;
  const checking = holders.check(pass);
  await new Promise((r) => setImmediate(r));

  holders.observe(wallet, 0n, 500);
  itemAt(calls, 1).reject(new Error("down"));

  await assert.rejects(checking, { code: "none" });
});

test("a check after an outage that finds tokens the feed can't watch has the wallet read again by age", async () => {
  const keypair = Keypair.generate();
  let covered = true;
  let lookups = 0;
  const { holders, clock } = gate({ balance: async () => ((lookups += 1), { amount: ONE_NEURON, slot: 100, covered }) });
  holders.setWatching(true);
  const { pass } = await signIn(holders, keypair);
  covered = false;
  await holders.recheck();
  const before = lookups;

  clock.t = 11 * 60_000;
  await holders.check(pass);

  assert.equal(lookups, before + 1);
});
