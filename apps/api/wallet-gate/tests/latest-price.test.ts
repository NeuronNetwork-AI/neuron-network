import test from "node:test";
import assert from "node:assert/strict";
import { Holders, HolderError } from "../index.ts";
import { CHAIN, DAY, MINUTE, START, anyPrice, newWallet, notYet, setup, signIn } from "./holders-bench.ts";
import type { Price } from "../token-price.ts";

const turn = () => new Promise((resolve) => setImmediate(resolve));
const PRICE = ["price", 503, "NEURON's price couldn't be checked just now. Try again in a minute.", 60];

async function refusal(answer: () => Promise<unknown>) {
  try {
    await answer();
  } catch (e) {
    assert.ok(e instanceof HolderError, `${e}`);
    return [e.code, e.status, e.message, e.retryIn];
  }
  return assert.fail("let in");
}

test("one price is asked for at a time, whoever is waiting for it", async () => {
  let asked = 0;
  let answer: (told: Price) => void = notYet;
  const price = () => ((asked += 1), new Promise<Price>((resolve) => (answer = resolve)));
  const holders = new Holders({ site: "https://neuronnetwork.dev", chain: CHAIN, balance: async () => 5000n, minUsd: 50, price });
  const waiting = [holders.holding(newWallet(), 0), holders.holding(newWallet(), 0)];
  await turn();

  answer({ usd: 1, decimals: 2 });

  assert.deepEqual([(await Promise.all(waiting)).map((h) => h.ok), asked], [[true, true], 1]);
});

test("a sale told while a sign-in and the price check wait for one price leaves the wallet no lower minimum later", async () => {
  const clock = { t: START };
  const market: { answer: (told: Price) => void } = { answer: notYet };
  let amount = 9000n;
  const holders = new Holders({ site: "https://neuronnetwork.dev", chain: CHAIN, now: () => clock.t, balance: async () => amount, minUsd: 50, minFrom: START + MINUTE, price: () => new Promise((resolve) => (market.answer = resolve)) });
  const { wallet } = await signIn(holders);
  clock.t += MINUTE;
  const looking = holders.holding(wallet, 0);
  await turn();

  holders.observe(wallet, 100n, 500);
  const checking = holders.reprice();
  market.answer({ usd: 1, decimals: 2 });
  await Promise.all([looking, checking]);
  clock.t += DAY + MINUTE;
  amount = 5000n;
  const later = holders.holding(wallet, 0);
  await turn();
  market.answer({ usd: 0.5, decimals: 2 });

  assert.equal((await later).ok, false);
});

test("a price that can't be read is said once a minute, with the age of the one that stands", async (t) => {
  const { clock, market, said, enters, start } = setup(t);
  const holders = start(undefined, { locksFile: null });
  market.down = true;
  await assert.rejects(enters(holders, 1n), { code: "price" });
  clock.t += MINUTE - 1;
  await assert.rejects(enters(holders, 1n), { code: "price" });
  market.down = false;
  await enters(holders, 1n);
  market.down = true;
  clock.t = START + 5 * MINUTE;
  await enters(holders, 1n);

  assert.deepEqual(said, ["holders: NEURON's price couldn't be asked (no answer)", "holders: NEURON's price couldn't be asked (no answer); the one from 4 min ago stands"]);
});

test("a wallet with plenty is turned away when no price was ever read, whatever the price service said", async () => {
  const wrong: (() => unknown)[] = [async () => Promise.reject(new Error("down")), () => { throw new Error("broken"); }, async () => null, async () => ({}), async () => ({ usd: 0, decimals: 2 }), async () => ({ usd: -1, decimals: 2 }), async () => ({ usd: NaN, decimals: 2 }), async () => ({ usd: 1 }), async () => ({ usd: 1, decimals: 1.5 })];

  for (const price of wrong) assert.deepEqual(await refusal(() => signIn(new Holders({ site: "https://neuronnetwork.dev", chain: CHAIN, minUsd: 50, price: anyPrice(price), balance: async () => 10n ** 15n }))), PRICE);
});

test("the last price stands for the price's age and an hour more, and at that moment stops", async (t) => {
  const { clock, market, held, start } = setup(t);
  const holders = start();
  await holders.reprice();
  market.down = true;
  const wallet = newWallet();
  held.set(wallet, 5000n);

  clock.t = START + 61 * MINUTE;
  assert.deepEqual(await refusal(() => holders.holding(wallet, 0)), PRICE);
  clock.t = START + 61 * MINUTE - 1;

  assert.equal((await holders.holding(wallet, 0)).ok, true);
});
