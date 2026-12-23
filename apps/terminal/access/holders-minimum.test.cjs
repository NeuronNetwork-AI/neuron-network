"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Keypair } = require("@solana/web3.js");
const { Holders } = require("./holders.cjs");

const wallet = Keypair.generate().publicKey.toBase58();

function holding(amount, price, minUsd = 50) {
  const holders = new Holders({ chain: () => "chain", balance: async () => amount, price: async () => price, minUsd, now: () => 0 });
  return holders.holding(wallet, 1);
}
const DOLLAR_IN_CENTS = { usd: 1, decimals: 2 };

test("a wallet one cent under the minimum is turned away", async () => {
  const held = await holding(4999n, DOLLAR_IN_CENTS);

  assert.equal(held.ok, false);
});

test("a wallet exactly at the minimum is let in", async () => {
  const held = await holding(5000n, DOLLAR_IN_CENTS);

  assert.equal(held.ok, true);
});

test("a balance past what a plain number holds exactly is still priced", async () => {
  const held = await holding(20_000_000_000_000_000_000n, { usd: 0.000001, decimals: 9 }, 20_000);

  assert.deepEqual([held.ok, held.value], [true, 20_000]);
});
