"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { START, MINUTE, DAY, newWallet, setup } = require("./holders-bench.cjs");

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
  const { start, enters } = setup(t);
  const holders = start();
  const { wallet } = await enters(holders, 5000n);

  assert.equal((await enters(holders, 0n, wallet)).ok, false);
  assert.equal(holders.locks.has(wallet), false);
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
  const { market, clock, start } = setup(t);
  const holders = start();
  await holders.priceNow();
  market.usd = 3;
  clock.t += DAY;
  await holders.priceNow();
  assert.equal(holders.meanUsd(), 2);

  clock.t += 1;

  assert.equal(holders.meanUsd(), 3);
});

test("the day's prices kept before a restart still hold back a spike after it", async (t) => {
  const { market, clock, start, enters } = setup(t);
  await start().priceNow();
  market.usd = 3;
  clock.t += 10 * MINUTE;

  const { ok } = await enters(start(), 2000n);

  assert.equal(ok, false);
});

test("past the most wallets it keeps a number for, the one that got in first is dropped", async (t) => {
  const { start, enters } = setup(t, { limits: { locksMax: 2 } });
  const holders = start();
  const wallets = [];
  for (let i = 0; i < 3; i += 1) wallets.push((await enters(holders, 5000n)).wallet);

  assert.deepEqual([...holders.locks.keys()], wallets.slice(1));
});

test("broken entries in the kept file are left out, and the good ones stand", (t) => {
  const { file, said, start } = setup(t);
  const good = newWallet();
  const locks = [["negative", "-5"], ["words", "lots"], ["number", 5000], [7, "5000"], ["empty", ""], [good, "5000"]];
  const samples = [[START, 1], [START, 0], [START, -1], [null, 1]];
  fs.writeFileSync(file, JSON.stringify({ locks, samples }));

  const holders = start();

  assert.deepEqual([...holders.locks], [[good, 5000n]]);
  assert.deepEqual(holders.samples, [[START, 1]]);
  assert.deepEqual(said, []);
});

test("a wallet is still let in when its number can't be written down, and the log says so", async (t) => {
  const { dir, said, start, enters } = setup(t);

  const { ok } = await enters(start(path.join(dir, "gone", "holder-locks.json")), 5000n);

  assert.equal(ok, true);
  assert.match(said.join("\n"), /the locks couldn't be kept in .*holder-locks\.json/);
});
