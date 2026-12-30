import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { START, MINUTE, DAY, itemAt, newWallet, setup } from "./holders-bench.ts";
import { LIMITS } from "../limits.ts";
import { Locks } from "../locks.ts";
import type { KeptLocks } from "./holders-bench.ts";

const kept = (file: string): KeptLocks => JSON.parse(fs.readFileSync(file, "utf8"));

test("a wallet that sells down to exactly the tokens $50 bought keeps its access after the price drops", async (t) => {
  const { market, clock, start, enters } = setup(t);
  const holders = start();
  const { wallet } = await enters(holders, 9000n);
  market.usd = 0.5;
  clock.t += DAY + MINUTE;

  assert.equal((await enters(holders, 5000n, wallet)).ok, true);
});

test("a wallet that sells one unit below the tokens $50 bought loses its access after the price drops", async (t) => {
  const { market, clock, start, enters } = setup(t);
  const holders = start();
  const { wallet } = await enters(holders, 9000n);
  market.usd = 0.5;
  clock.t += DAY + MINUTE;

  assert.equal((await enters(holders, 4999n, wallet)).ok, false);
});

test("a wallet that sold below its tokens and buys them back at a lower price is not let in on the old number", async (t) => {
  const { market, clock, start, enters } = setup(t);
  const holders = start();
  const { wallet } = await enters(holders, 5000n);
  market.usd = 0.5;
  clock.t += DAY + MINUTE;
  await enters(holders, 4999n, wallet);

  assert.equal((await enters(holders, 5000n, wallet)).ok, false);
});

test("a wallet that sold below its tokens is still judged afresh after a restart", async (t) => {
  const { market, clock, start, enters } = setup(t);
  const holders = start();
  const { wallet } = await enters(holders, 5000n);
  await enters(holders, 4999n, wallet);
  market.usd = 0.5;
  clock.t += DAY + MINUTE;

  assert.equal((await enters(start(), 5000n, wallet)).ok, false);
});

test("a wallet that sells everything is turned away and has nothing kept for it", async (t) => {
  const { file, start, enters } = setup(t);
  const holders = start();
  const { wallet } = await enters(holders, 5000n);

  assert.equal((await enters(holders, 0n, wallet)).ok, false);
  assert.deepEqual(kept(file).locks, []);
});

test("a wallet that got in keeps its access after a restart while the price can't be asked", async (t) => {
  const { market, start, enters } = setup(t);
  const { wallet } = await enters(start(), 5000n);
  market.down = true;

  assert.equal((await enters(start(), 5000n, wallet)).ok, true);
});

test("one wallet's kept tokens don't let in another wallet", async (t) => {
  const { market, clock, start, enters } = setup(t);
  const holders = start();
  await enters(holders, 5000n);
  market.usd = 0.5;
  clock.t += DAY + MINUTE;

  assert.equal((await enters(holders, 5000n)).ok, false);
});

test("a price from exactly a day ago still counts towards the mean, and one a moment older doesn't", async (t) => {
  const { market, clock, held, start } = setup(t);
  const holders = start();
  const oneToken = newWallet();
  held.set(oneToken, 100n);
  const meanUsd = async () => (await holders.holding(oneToken, 0)).value;
  await holders.reprice();
  market.usd = 3;
  clock.t += DAY;
  await holders.reprice();
  assert.equal(await meanUsd(), 2);

  clock.t += 1;

  assert.equal(await meanUsd(), 3);
});

test("the day's prices kept before a restart still hold back a spike after it", async (t) => {
  const { market, clock, start, enters } = setup(t);
  await start().reprice();
  market.usd = 3;
  clock.t += 10 * MINUTE;

  const { ok } = await enters(start(), 2000n);

  assert.equal(ok, false);
});

test("past the most wallets it keeps a number for, the one that got in first is dropped", async (t) => {
  const { file, start, enters } = setup(t, { limits: { locksMax: 2 } });
  const holders = start();
  const wallets: string[] = [];
  for (let i = 0; i < 3; i += 1) wallets.push((await enters(holders, 5000n)).wallet);

  assert.deepEqual(kept(file).locks.map(([wallet]) => wallet), wallets.slice(1));
});

test("broken entries in the kept file are left out, and the good ones stand", async (t) => {
  const { file, clock, market, said, start } = setup(t);
  const good = newWallet();
  const locks = [["negative", "-5"], ["words", "lots"], ["number", 5000], [7, "5000"], ["empty", ""], [good, "5000"]];
  const samples = [[START, 1], [START, 0], [START, -1], [null, 1]];
  fs.writeFileSync(file, JSON.stringify({ locks, samples }));

  const holders = start();
  market.usd = 3;
  clock.t += MINUTE;
  await holders.reprice();

  assert.deepEqual(kept(file), { locks: [[good, "5000"]], samples: [[START, 1], [START + MINUTE, 3]] });
  assert.deepEqual(said, []);
});

test("a wallet is still let in when its number can't be written down, and the log says so", async (t) => {
  const { dir, said, start, enters } = setup(t);

  const { ok } = await enters(start(path.join(dir, "gone", "holder-locks.json")), 5000n);

  assert.equal(ok, true);
  assert.match(said.join("\n"), /the locks couldn't be kept in .*holder-locks\.json/);
});

function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return state / 0x80000000;
  };
}

test("whatever the price and the balance, a wallet that qualifies is held to the fewest tokens worth the minimum", (t) => {
  const { file } = setup(t);
  const random = randomFrom(63);
  const between = (least: number, most: number) => least * (most / least) ** random();
  const seen = { in: 0, out: 0 };

  for (let i = 0; i < 400; i += 1) {
    const minUsd = between(0.5, 5000);
    const usd = between(0.000001, 100);
    const decimals = Math.floor(random() * 7);
    const amount = BigInt(Math.floor(((minUsd * between(0.01, 100)) / usd) * 10 ** decimals));
    fs.rmSync(file, { force: true });
    const locks = new Locks({ file, now: () => START, limits: LIMITS, log: assert.fail });
    const worthOf = (tokens: bigint) => (Number(tokens) / 10 ** decimals) * usd;

    const value = locks.qualify("wallet", amount, { minUsd, price: { usd, decimals } });

    const isIn = worthOf(amount) >= minUsd;
    seen[isIn ? "in" : "out"] += 1;
    assert.equal(value >= minUsd, isIn);
    assert.equal(locks.keeps("wallet", amount), isIn);
    if (!isIn) continue;
    const least = BigInt(itemAt(kept(file).locks, 0)[1]);
    const rounding = 1 + 1e-9;
    assert.ok(least <= amount && worthOf(least) * rounding >= minUsd && worthOf(least - 1n) < minUsd * rounding, `${least} of ${amount} at ${usd}, for ${minUsd}`);
    assert.equal(locks.keeps("wallet", least), true);
    assert.equal(locks.keeps("wallet", least - 1n), false);
    assert.equal(locks.keeps("wallet", amount), false);
  }

  assert.ok(seen.in > 100 && seen.out > 100);
});
