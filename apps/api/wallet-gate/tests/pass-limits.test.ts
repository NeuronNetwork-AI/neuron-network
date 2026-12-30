import test from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import { Holders } from "../index.ts";
import { CHAIN, DAY, MINUTE, START, newWallet, signIn } from "./holders-bench.ts";
import { LIMITS, type Limits } from "../limits.ts";
import { Passes } from "../passes.ts";

function gate(limits: Partial<Limits> = {}) {
  const clock = { t: START };
  const world = { lookups: 0 };
  const holders = new Holders({ site: "https://neuronnetwork.dev", chain: CHAIN, now: () => clock.t, limits, balance: async () => ((world.lookups += 1), 5n) });
  return { clock, world, holders };
}

test("a pass is 24 random bytes, new each time, and stands for a day", async () => {
  const { clock, holders } = gate();
  const keypair = Keypair.generate();

  const first = await signIn(holders, keypair);
  clock.t += 1;
  const second = await signIn(holders, keypair);

  assert.match(first.pass, /^[A-Za-z0-9_-]{32}$/);
  assert.deepEqual([Object.keys(first), first.until, first.minUsd], [["pass", "wallet", "until", "minUsd"], START + DAY, null]);
  assert.notEqual(second.pass, first.pass);
});

test("a wallet's sixth pass ends its oldest and leaves its other four", async () => {
  const { clock, holders } = gate();
  const keypair = Keypair.generate();
  const passes: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    clock.t += 1;
    passes.push((await signIn(holders, keypair)).pass);
  }

  const stands = await Promise.all(passes.map((pass) => holders.check(pass).then(() => true, () => false)));

  assert.deepEqual(stands, [false, true, true, true, true, true]);
});

test("past the most passes kept, the oldest of all makes room, whoever has it", async () => {
  const { holders } = gate({ passesMax: 2 });
  const passes: string[] = [];
  for (let i = 0; i < 3; i += 1) passes.push((await signIn(holders)).pass);

  const stands = await Promise.all(passes.map((pass) => holders.check(pass).then(() => true, () => false)));

  assert.deepEqual([stands, holders.info().passes], [[false, true, true], 2]);
});

test("past the most passes kept, wallets that keep their place go last", () => {
  const passes = new Passes({ file: null, now: () => 0, limits: { ...LIMITS, passesMax: 3 }, log: () => {}, keepsPlace: () => new Set(["lender"]) });
  const lenders = passes.give("lender").pass;
  const first = passes.give("stranger 1").pass;
  const second = passes.give("stranger 2").pass;

  const third = passes.give("stranger 3").pass;

  assert.deepEqual([lenders, first, second, third].map((pass) => passes.walletOf(pass)), ["lender", null, "stranger 2", "stranger 3"]);
});

test("120 balances are looked up in a minute for everyone together, and the next one a minute after the first", async () => {
  const { clock, world, holders } = gate();
  for (let i = 0; i < 120; i += 1) await holders.holding(newWallet(), 0);

  await assert.rejects(holders.holding(newWallet(), 0), { code: "busy" });
  clock.t += MINUTE - 1;
  await assert.rejects(holders.holding(newWallet(), 0), { code: "busy" });
  clock.t += 1;
  await holders.holding(newWallet(), 0);

  assert.equal(world.lookups, 121);
});

test("a balance is read again once it is exactly ten minutes old for a pass, and twenty seconds old for a sign-in", async () => {
  const { clock, world, holders } = gate();
  const keypair = Keypair.generate();
  const { pass } = await signIn(holders, keypair);
  const counts: number[] = [];
  for (const at of [20_000 - 1, 20_000]) {
    clock.t = START + at;
    await signIn(holders, keypair);
    counts.push(world.lookups);
  }
  for (const at of [20_000 + 10 * MINUTE - 1, 20_000 + 10 * MINUTE]) {
    clock.t = START + at;
    await holders.check(pass);
    counts.push(world.lookups);
  }

  assert.deepEqual(counts, [1, 2, 2, 3]);
});

test("what the health check and the page are told has these names", () => {
  const { holders } = gate();
  const minimum = new Holders({ site: "https://neuronnetwork.dev", chain: CHAIN, now: () => START, balance: async () => 5n, minUsd: 50, minFrom: START + 1, price: async () => ({ usd: 1, decimals: 2 }) });

  assert.deepEqual(holders.info(), { mint: "9qaj3NxuBaxCAvFg6PeJyhVwBdyn35fTx6z4bmSApump", passes: 0, watching: false, unknown: false, asked: 0, failed: 0, minUsd: null, usdPrice: null });
  assert.deepEqual([minimum.info().minUsd, minimum.rule()], [null, { minUsd: 50, minFrom: new Date(START + 1).toISOString() }]);
});
