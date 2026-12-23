"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Holders, NEURON_MINT } = require("./index.ts");
const { BalanceFeed } = require("./balance-feed.ts");
const { holdersFor } = require("./opening.ts");
const { gatePlan } = require("./settings.ts");
const { PLENTY, fakeProvider } = require("./fake-provider.ts");
const { CHAIN, MINUTE, START, newWallet, setup, signIn } = require("./holders-bench.ts");

const TWO = { GATE_PROVIDERS: "alpha,beta", GATE_ALPHA_RPC_URL: "alpha", GATE_ALPHA_WS_URL: "wss://a", GATE_BETA_RPC_URL: "beta", GATE_BETA_WS_URL: "wss://b", GATE_TEST_DAY: "off" };
const turn = () => new Promise((resolve) => setImmediate(resolve));

function overTwoProviders(answers) {
  const asked = [];
  const said = [];
  const fetch = async (url, { body }) => {
    asked.push(url);
    const [owner] = JSON.parse(body).params;
    const told = answers[url];
    if (told instanceof Error) throw told;
    if (typeof told === "number") return { ok: false, status: told };
    return { ok: true, status: 200, json: async () => ({ result: { value: [{ account: { data: { parsed: { info: { mint: NEURON_MINT, owner, tokenAmount: { amount: told } } } } } }] } }) };
  };
  const holders = holdersFor(gatePlan(TWO), { mint: NEURON_MINT, chain: () => CHAIN, price: async () => ({ usd: 1, decimals: 6 }), fetch, log: (m) => said.push(m) });
  return { asked, said, holders };
}

test("the second provider is asked only when the first has no answer", async () => {
  const working = overTwoProviders({ alpha: "50000000", beta: "0" });
  const failing = overTwoProviders({ alpha: new Error("timed out"), beta: "50000000" });

  assert.equal(typeof (await signIn(working.holders)).pass, "string");
  assert.equal(typeof (await signIn(failing.holders)).pass, "string");

  assert.deepEqual([working.asked, failing.asked, failing.said], [["alpha"], ["alpha", "beta"], []]);
});

test("a first provider that says the wallet is empty is believed, whatever the second would say", async () => {
  const { asked, holders } = overTwoProviders({ alpha: "0", beta: "50000000" });

  await assert.rejects(signIn(holders), { code: "none" });

  assert.deepEqual(asked, ["alpha"]);
});

test("with neither provider answering nobody is let in, and the log gives the last one's reason", async () => {
  const { said, holders } = overTwoProviders({ alpha: new Error("timed out"), beta: 429 });

  await assert.rejects(signIn(holders), { code: "lookup", status: 503 });

  assert.deepEqual(said, ["holders: Solana couldn't be asked what a wallet holds (Solana answered 429); 1 of 1 lookups have had no answer"]);
});

test("one price is asked for at a time, whoever is waiting for it", async () => {
  let asked = 0;
  let answer;
  const price = () => ((asked += 1), new Promise((resolve) => (answer = resolve)));
  const holders = new Holders({ chain: CHAIN, balance: async () => 5000n, minUsd: 50, price });
  const waiting = [holders.holding(newWallet(), 0), holders.holding(newWallet(), 0)];
  await turn();

  answer({ usd: 1, decimals: 2 });

  assert.deepEqual([(await Promise.all(waiting)).map((h) => h.ok), asked], [[true, true], 1]);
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

test("a wallet with a pass that the feed watches is remembered however long ago it was read", async () => {
  const clock = { t: START };
  let lookups = 0;
  const holders = new Holders({ chain: CHAIN, now: () => clock.t, limits: { passMs: 1000 * MINUTE }, balance: async () => ((lookups += 1), 5n), onWatch: () => true });
  holders.setWatching(true);
  const { pass, wallet } = await signIn(holders);

  clock.t += 500 * MINUTE;
  holders.sweep();

  assert.deepEqual([await holders.check(pass), lookups], [wallet, 1]);
});

test("a feed that fails to take a wallet leaves it read again by age", async () => {
  const clock = { t: START };
  let lookups = 0;
  const holders = new Holders({ chain: CHAIN, now: () => clock.t, balance: async () => ((lookups += 1), 5n), onWatch: () => { throw new Error("broken"); } });
  holders.setWatching(true);
  const { pass } = await signIn(holders);

  clock.t += 10 * MINUTE;
  await holders.check(pass);

  assert.equal(lookups, 2);
});

test("each thing that goes wrong with a provider is one line in the log, naming the provider and never the wallet", async () => {
  const clock = { t: 0 };
  const said = [];
  const [a, b] = [fakeProvider("alpha"), fakeProvider("beta")];
  let feed;
  const holders = new Holders({ chain: CHAIN, now: () => clock.t, balance: async () => PLENTY, onWatch: (wallet) => feed.watch(wallet) });
  feed = new BalanceFeed({ providers: [a, b], holders, now: () => clock.t, log: (m) => said.push(m) });
  await feed.start();
  a.confirms = Promise.reject(new Error("no room"));
  await signIn(holders);
  a.handlers.onSlot(700);
  a.read = async () => Promise.reject(new Error("behind"));
  a.handlers.onMiss("anyone");
  await feed.tick();
  clock.t = 31_000;
  b.handlers.onSlot(701);
  a.open = async () => Promise.reject(new Error("refused"));
  await feed.tick();
  b.handlers.onClose();

  assert.deepEqual(said, [
    "gate: alpha couldn't watch a wallet (no room)",
    "gate: alpha couldn't read a wallet from block 700 (behind)",
    "gate: alpha has told no block for 31 s; replacing the connection",
    "gate: alpha couldn't be opened (refused)",
    "gate: neither Solana provider can be reached; wallets that were passing keep their access",
  ]);
});
