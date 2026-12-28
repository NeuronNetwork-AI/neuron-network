import test from "node:test";
import assert from "node:assert/strict";
import { NEURON_MINT } from "../index.ts";
import { tokenPrice } from "../token-price.ts";
import { fakeFetch } from "./fake-fetch.ts";

test("NEURON's price is read from Jupiter's answer for its mint, and nothing else is taken for one", async () => {
  const asked: string[] = [];
  const answer = (status: number, body: unknown) => fakeFetch(async (url) => (asked.push(url), { ok: status === 200, status, json: async () => body }));
  const good = { [NEURON_MINT]: { usdPrice: 0.0001286, decimals: 6, liquidity: 15643 } };
  assert.deepEqual(await tokenPrice("https://lite-api.jup.ag/price/v3", NEURON_MINT, { fetch: answer(200, good) }), { usd: 0.0001286, decimals: 6 });
  assert.equal(asked[0], `https://lite-api.jup.ag/price/v3?ids=${NEURON_MINT}`);
  for (const body of [{}, { other: good[NEURON_MINT] }, { [NEURON_MINT]: { usdPrice: 0, decimals: 6 } }, { [NEURON_MINT]: { usdPrice: "0.1", decimals: 6 } }, { [NEURON_MINT]: { usdPrice: 0.1 } }, null]) {
    await assert.rejects(tokenPrice("u", NEURON_MINT, { fetch: answer(200, body) }), /no price/);
  }
  await assert.rejects(tokenPrice("u", NEURON_MINT, { fetch: answer(500, {}) }), /answered 500/);
});

test("a price is given up on after eight seconds", async (t) => {
  const limits: number[] = [];
  t.mock.method(AbortSignal, "timeout", (ms: number) => (limits.push(ms), new AbortController().signal));

  await assert.rejects(tokenPrice("url", NEURON_MINT, { fetch: fakeFetch(async () => ({ ok: false, status: 504 })) }), { message: "the price service answered 504" });

  assert.deepEqual(limits, [8000]);
});
