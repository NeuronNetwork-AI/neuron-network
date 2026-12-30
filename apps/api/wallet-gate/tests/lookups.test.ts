import test from "node:test";
import assert from "node:assert/strict";
import { Holders, NEURON_MINT } from "../index.ts";
import { BalanceFeed } from "../balance-feed.ts";
import { holdersFor } from "../opening.ts";
import { gatePlan } from "../settings.ts";
import { PLENTY, fakeProvider, handlersOf } from "./fake-provider.ts";
import { CHAIN, MINUTE, START, newWallet, notYet, signIn } from "./holders-bench.ts";
import { fakeFetch } from "./fake-fetch.ts";

const TWO = { GATE_PROVIDERS: "alpha,beta", GATE_ALPHA_RPC_URL: "alpha", GATE_ALPHA_WS_URL: "wss://a", GATE_BETA_RPC_URL: "beta", GATE_BETA_WS_URL: "wss://b", GATE_TEST_DAY: "off" };

function overTwoProviders(answers: Record<string, Error | number | string>) {
  const asked: string[] = [];
  const said: string[] = [];
  const fetch = fakeFetch(async (url, { body }) => {
    asked.push(url);
    const [owner] = JSON.parse(body).params;
    const told = answers[url];
    if (told instanceof Error) throw told;
    if (typeof told === "number") return { ok: false, status: told };
    return { ok: true, status: 200, json: async () => ({ result: { value: [{ account: { data: { parsed: { info: { mint: NEURON_MINT, owner, tokenAmount: { amount: told } } } } } }] } }) };
  });
  const holders = holdersFor(gatePlan(TWO), { mint: NEURON_MINT, site: "https://neuronnetwork.dev", chain: () => CHAIN, price: async () => ({ usd: 1, decimals: 6 }), fetch, log: (m) => said.push(m) });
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

test("a wallet with a pass that the feed watches is remembered however long ago it was read", async () => {
  const clock = { t: START };
  let lookups = 0;
  const holders = new Holders({ site: "https://neuronnetwork.dev", chain: CHAIN, now: () => clock.t, limits: { passMs: 1000 * MINUTE }, balance: async () => ((lookups += 1), 5n), onWatch: () => true });
  holders.setWatching(true);
  const { pass, wallet } = await signIn(holders);

  clock.t += 500 * MINUTE;
  holders.sweep();

  assert.deepEqual([await holders.check(pass), lookups], [wallet, 1]);
});

test("a feed that fails to take a wallet leaves it read again by age", async () => {
  const clock = { t: START };
  let lookups = 0;
  const holders = new Holders({ site: "https://neuronnetwork.dev", chain: CHAIN, now: () => clock.t, balance: async () => ((lookups += 1), 5n), onWatch: () => { throw new Error("broken"); } });
  holders.setWatching(true);
  const { pass } = await signIn(holders);

  clock.t += 10 * MINUTE;
  await holders.check(pass);

  assert.equal(lookups, 2);
});

test("each thing that goes wrong with a provider is one line in the log, naming the provider and never the wallet", async () => {
  const clock = { t: 0 };
  const said: string[] = [];
  const [a, b] = [fakeProvider("alpha"), fakeProvider("beta")];
  let feed: BalanceFeed;
  const holders = new Holders({ site: "https://neuronnetwork.dev", chain: CHAIN, now: () => clock.t, balance: async () => PLENTY, onWatch: (wallet) => feed.watch(wallet) });
  feed = new BalanceFeed({ providers: [a, b], holders, now: () => clock.t, log: (m) => said.push(m) });
  await feed.start();
  a.confirms = Promise.reject(new Error("no room"));
  await signIn(holders);
  handlersOf(a).onSlot(700);
  a.read = async () => Promise.reject(new Error("behind"));
  handlersOf(a).onMiss("anyone");
  await feed.tick();
  clock.t = 31_000;
  handlersOf(b).onSlot(701);
  a.open = async () => Promise.reject(new Error("refused"));
  await feed.tick();
  handlersOf(b).onClose();

  assert.deepEqual(said, [
    "gate: alpha couldn't watch a wallet (no room)",
    "gate: alpha couldn't read a wallet from block 700 (behind)",
    "gate: alpha has told no block for 31 s; replacing the connection",
    "gate: alpha couldn't be opened (refused)",
    "gate: neither Solana provider can be reached; wallets that were passing keep their access",
  ]);
});

test("a wallet already being looked up is waited for even when no more lookups are left this minute", async () => {
  let answer: (amount: bigint) => void = notYet;
  const balance = () => new Promise<bigint>((resolve) => (answer = resolve));
  const holders = new Holders({ site: "https://neuronnetwork.dev", chain: () => CHAIN, now: () => START, balance, limits: { lookupsPerMin: 1 } });
  const wallet = newWallet();

  const both = Promise.all([holders.holding(wallet, 0), holders.holding(wallet, 0)]);
  await new Promise(setImmediate);
  answer(5n);

  assert.deepEqual((await both).map(({ ok }) => ok), [true, true]);
  await assert.rejects(holders.holding(newWallet(), 0), { code: "busy" });
});

test("a price is used for as long as the setting says before it is asked for again", async () => {
  const clock = { t: START };
  let asked = 0;
  const price = async () => {
    asked += 1;
    return { usd: 1, decimals: 6 };
  };
  const holders = holdersFor(gatePlan({ ...TWO, GATE_PRICE_MINUTES: "10" }), { mint: NEURON_MINT, site: "https://neuronnetwork.dev", chain: () => CHAIN, now: () => clock.t, price, fetch: fakeFetch(async () => ({ ok: false, status: 500 })) });
  const wallet = newWallet();
  const checkedWith = async (amount: bigint) => {
    holders.observe(wallet, amount);
    await holders.holding(wallet, MINUTE);
    return asked;
  };

  const atFirst = await checkedWith(1n);
  clock.t += 10 * MINUTE - 1;
  const justBefore = await checkedWith(2n);
  clock.t += 1;
  const atTen = await checkedWith(3n);

  assert.deepEqual([atFirst, justBefore, atTen], [1, 1, 2]);
});
