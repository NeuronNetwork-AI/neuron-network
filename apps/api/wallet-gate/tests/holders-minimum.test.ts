import test from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import { Holders } from "../index.ts";
import type { Price } from "../token-price.ts";
import type { Verdict } from "../verdict.ts";

const wallet = Keypair.generate().publicKey.toBase58();

function holding(amount: bigint, price: Price, minUsd = 50): Promise<Verdict> {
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
