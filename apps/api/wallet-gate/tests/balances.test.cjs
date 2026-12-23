"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Balances } = require("../balances.ts");
const { MINUTE, START } = require("../holders-bench.ts");
const { LIMITS } = require("../limits.ts");

const WALLET = "11111111111111111111111111111112";

function setup() {
  const clock = { t: START };
  const balances = new Balances({ read: async () => 5n, isInUse: () => true, now: () => clock.t, limits: LIMITS, log: assert.fail });
  return { clock, balances };
}

test("a balance nobody uses is forgotten once it could no longer stand", async () => {
  const { clock, balances } = setup();
  await balances.amountOf(WALLET, 0);

  clock.t += 70 * MINUTE - 1;
  balances.sweep(new Set());
  assert.equal(balances.known.size, 1);
  clock.t += 1;
  balances.sweep(new Set());

  assert.equal(balances.known.size, 0);
});

test("a balance the feed tells is kept for as long as its wallet is in use", async () => {
  const { clock, balances } = setup();
  balances.watching = true;
  await balances.amountOf(WALLET, 0);

  clock.t += 1000 * MINUTE;
  balances.sweep(new Set([WALLET]));

  assert.equal(balances.known.size, 1);
});
