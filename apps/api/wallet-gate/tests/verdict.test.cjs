"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Holders, HolderError } = require("../index.ts");
const { CHAIN, DAY, MINUTE, START, signIn } = require("../holders-bench.ts");

const priced = (usd, minUsd = 50) => ({ minUsd, price: async () => ({ usd, decimals: 2 }) });

async function refusal(answer) {
  try {
    await answer();
  } catch (e) {
    assert.ok(e instanceof HolderError, `${e}`);
    return [e.code, e.status, e.message, e.retryIn];
  }
  return assert.fail("let in");
}

function gate(options = {}) {
  const clock = { t: START };
  const world = { amount: 5n };
  const holders = new Holders({ chain: () => CHAIN, now: () => clock.t, balance: async () => world.amount, ...options });
  return { clock, world, holders };
}

for (const [what, amount, usd, minUsd, words] of [
  ["nothing", 0n, 1, 50, "doesn't hold any NEURON. The model is open to wallets that hold at least $50 of it."],
  ["under a cent", 1n, 0.5, 50, "holds less than $0.01 of NEURON. The model is open to wallets that hold at least $50 of it."],
  ["one cent", 1n, 1, 50, "holds about $0.01 of NEURON. The model is open to wallets that hold at least $50 of it."],
  ["a cent too little", 1249n, 1, 12.5, "holds about $12.49 of NEURON. The model is open to wallets that hold at least $12.50 of it."],
]) {
  test(`a wallet holding ${what} is told its worth and the minimum`, async () => {
    const { world, holders } = gate(priced(usd, minUsd));
    world.amount = amount;

    assert.deepEqual(await refusal(() => signIn(holders)), ["none", 403, `This wallet ${words}`, undefined]);
  });
}

for (const [what, amount, minWhole, words] of [
  ["nothing", 0n, 1, "doesn't hold any NEURON. During its test day the model is open to wallets that hold at least 1 NEURON."],
  ["a millionth", 1n, 1, "holds 0.000001 NEURON. During its test day the model is open to wallets that hold at least 1 NEURON."],
  ["twenty of thirty", 20_000_000n, 30, "holds 20 NEURON. During its test day the model is open to wallets that hold at least 30 NEURON."],
  ["1.25 of 2.5", 1_250_000n, 2.5, "holds 1.25 NEURON. During its test day the model is open to wallets that hold at least 2.5 NEURON."],
]) {
  test(`on its test day a wallet holding ${what} is told the tokens it needs`, async () => {
    const { world, holders } = gate({ ...priced(1), testDay: { ms: DAY, minWhole } });
    world.amount = amount;

    assert.deepEqual(await refusal(() => signIn(holders)), ["none", 403, `This wallet ${words}`, undefined]);
  });
}

test("a wallet that empties on its test day is told it holds none right now", async () => {
  const { clock, world, holders } = gate({ ...priced(1), testDay: { ms: DAY, minWhole: 1 } });
  world.amount = 1_000_000n;
  const { pass } = await signIn(holders);
  world.amount = 0n;
  clock.t += 11 * MINUTE;

  assert.equal((await refusal(() => holders.check(pass)))[2], "This wallet doesn't hold any NEURON right now. During its test day the model is open to wallets that hold at least 1 NEURON.");
});
