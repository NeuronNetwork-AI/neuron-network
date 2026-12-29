import test from "node:test";
import assert from "node:assert/strict";
import { Holders } from "../index.ts";
import { CHAIN, MINUTE, newWallet, SITE, START } from "./holders-bench.ts";

function followed(onWatch: () => boolean) {
  const clock = { t: START };
  const watched: string[] = [];
  const asked: string[] = [];
  const holders = new Holders({
    site: SITE,
    chain: CHAIN,
    now: () => clock.t,
    balance: async (wallet) => (asked.push(wallet), 5n),
    onWatch: (wallet) => (watched.push(wallet), onWatch()),
  });
  holders.setWatching(true);
  return { holders, clock, watched, asked };
}

test("a lender's wallet is followed live, so its balance is looked up once and a sale is seen at once", async () => {
  const { holders, clock, watched, asked } = followed(() => true);
  const wallet = newWallet();
  holders.followLenders([wallet]);
  await holders.lenderVerdict(wallet);
  clock.t += 500 * MINUTE;
  holders.followLenders([wallet]);
  holders.sweep();

  assert.equal((await holders.lenderVerdict(wallet)).ok, true);
  holders.observe(wallet, 0n);

  assert.equal((await holders.lenderVerdict(wallet)).ok, false);
  assert.deepEqual([watched, asked, holders.watchedWallets()], [[wallet], [wallet], [wallet]]);
});

test("a lender's wallet the feed can't follow is looked up each time", async () => {
  const { holders, clock, asked } = followed(() => false);
  const wallet = newWallet();
  holders.followLenders([wallet]);
  await holders.lenderVerdict(wallet);
  clock.t += MINUTE / 2;
  await holders.lenderVerdict(wallet);

  assert.equal(asked.length, 2);
});

test("a wallet that lends no more is no longer followed", () => {
  const { holders } = followed(() => true);
  holders.followLenders([newWallet()]);

  holders.followLenders([]);

  assert.deepEqual(holders.watchedWallets(), []);
});

test("with neither provider reachable a lender's balance is not answered from memory", async () => {
  const { holders, clock } = followed(() => true);
  const wallet = newWallet();
  await holders.lenderVerdict(wallet);
  holders.setWatching(false);
  holders.setUnknown(true);
  clock.t += MINUTE;

  await assert.rejects(holders.lenderVerdict(wallet), { code: "lookup" });
  assert.equal((await holders.holding(wallet, 0)).ok, true);
});
