import test from "node:test";
import assert from "node:assert/strict";
import { gatePlan } from "../settings.ts";
import type { Env } from "../settings.ts";

const HOUR = 3600_000;
const TWO = { GATE_PROVIDERS: "alpha,beta", GATE_ALPHA_RPC_URL: "https://a/rpc", GATE_ALPHA_WS_URL: "wss://a/ws", GATE_BETA_RPC_URL: "https://b/rpc", GATE_BETA_WS_URL: "wss://b/ws" };
const DEFAULTS = { minNeuron: 1, minUsd: 50, minFrom: null, testDay: true, testDayMs: 24 * HOUR, priceMs: 600_000 };
const EMPTY = { GATE_MIN_NEURON: "", GATE_MIN_USD: "", HOLDERS_MIN_USD: "", GATE_MIN_USD_FROM: "", HOLDERS_MIN_USD_FROM: "", GATE_TEST_DAY: "", GATE_TEST_DAY_HOURS: "", GATE_PRICE_MINUTES: "" };

const UNSET: [string, Env][] = [["not set", {}], ["set to nothing", EMPTY]];
for (const [what, env] of UNSET) {
  test(`a setting that is ${what} has its default`, () => {
    assert.deepEqual(gatePlan({ ...TWO, ...env }), { mode: "watched", rule: DEFAULTS, notes: [], problem: null, providers: [{ name: "alpha", rpc: "https://a/rpc", ws: "wss://a/ws" }, { name: "beta", rpc: "https://b/rpc", ws: "wss://b/ws" }] });
  });
}

const ONE_SET: [name: string, value: string, field: string, read: unknown][] = [
  ["GATE_MIN_NEURON", "0.5", "minNeuron", 0.5],
  ["GATE_MIN_USD", "12.5", "minUsd", 12.5],
  ["HOLDERS_MIN_USD", "20", "minUsd", 20],
  ["GATE_MIN_USD_FROM", "2026-12-22T14:00:00Z", "minFrom", Date.UTC(2026, 11, 22, 14)],
  ["HOLDERS_MIN_USD_FROM", "2026-12-22T14:00:00Z", "minFrom", Date.UTC(2026, 11, 22, 14)],
  ["GATE_TEST_DAY", "off", "testDay", false],
  ["GATE_TEST_DAY_HOURS", "36", "testDayMs", 36 * HOUR],
  ["GATE_PRICE_MINUTES", "3", "priceMs", 180_000],
];
for (const [name, value, field, read] of ONE_SET) {
  test(`${name} sets one thing and leaves the rest at their defaults`, () => {
    assert.deepEqual(gatePlan({ [name]: value }).rule, { ...DEFAULTS, [field]: read });
  });
}

const WRONG: [Env, string][] = [
  [{ GATE_MIN_NEURON: "-1" }, "GATE_MIN_NEURON is a number above zero, not -1"],
  [{ GATE_MIN_USD: "lots" }, "GATE_MIN_USD is a number above zero, not lots"],
  [{ HOLDERS_MIN_USD: "0" }, "HOLDERS_MIN_USD is a number above zero, not 0"],
  [{ GATE_TEST_DAY_HOURS: "Infinity" }, "GATE_TEST_DAY_HOURS is a number above zero, not Infinity"],
  [{ GATE_PRICE_MINUTES: "NaN" }, "GATE_PRICE_MINUTES is a number above zero, not NaN"],
  [{ GATE_MIN_USD_FROM: "soon" }, "GATE_MIN_USD_FROM is a time such as 2026-12-22T14:00:00Z, not soon"],
  [{ HOLDERS_MIN_USD_FROM: "soon" }, "HOLDERS_MIN_USD_FROM is a time such as 2026-12-22T14:00:00Z, not soon"],
  [{ GATE_TEST_DAY: "ON" }, "GATE_TEST_DAY is on or off, not ON"],
];
for (const [env, message] of WRONG) {
  test(`a wrong ${Object.keys(env)[0]} stops the start and is named, with its value`, () => {
    assert.throws(() => gatePlan({ ...TWO, ...env }), { message });
  });
}

const INCOMPLETE: [string, Env, string][] = [
  ["one provider", { ...TWO, GATE_PROVIDERS: "alpha" }, "the gate needs two different Solana providers (GATE_PROVIDERS), and has 1"],
  ["a provider with no RPC address", { ...TWO, GATE_BETA_RPC_URL: "" }, "GATE_BETA_RPC_URL is the address of beta's Solana RPC"],
  ["a provider with no websocket address", { ...TWO, GATE_ALPHA_WS_URL: "" }, "GATE_ALPHA_WS_URL is the address of alpha's Solana websocket"],
  ["a provider with an odd name", { ...TWO, GATE_PROVIDERS: "alpha,b-2" }, "GATE_PROVIDERS names a provider with letters and digits, not b-2"],
  ["helius with no key", { ...TWO, GATE_PROVIDERS: "alpha,helius" }, "the gate's helius provider needs HELIUS_API_KEY"],
];
for (const [what, env, problem] of INCOMPLETE) {
  test(`with ${what} the gate is closed and says what is missing, or goes by the old RPC when that is set`, () => {
    const closed = gatePlan(env);
    const polled = gatePlan({ ...env, HOLDERS_RPC_URL: "https://old/rpc" });

    assert.deepEqual([closed.mode, closed.providers, closed.problem], ["closed", [], `${problem}; no wallet can be checked, so gated models and tools stay closed`]);
    assert.deepEqual([polled.mode, polled.providers, polled.problem], ["polled", [{ name: "holders-rpc", rpc: "https://old/rpc", ws: null }], `${problem}; HOLDERS_RPC_URL alone is used, asked when a wallet signs in and while its pass is used`]);
  });
}

test("helius's own addresses stand over the ones made from its key, and with both set it needs no key", () => {
  const env = { ...TWO, GATE_PROVIDERS: " Helius , alpha,ALPHA" };
  const rpc = "https://h/rpc";
  const ws = "wss://h/ws";

  assert.deepEqual(gatePlan({ ...env, HELIUS_API_KEY: "k", GATE_HELIUS_RPC_URL: rpc }).providers[0], { name: "helius", rpc, ws: "wss://mainnet.helius-rpc.com/?api-key=k" });
  assert.deepEqual(gatePlan({ ...env, GATE_HELIUS_RPC_URL: rpc, GATE_HELIUS_WS_URL: ws }).providers.map((p) => [p.name, p.rpc]), [["helius", rpc], ["alpha", "https://a/rpc"]]);
});

test("a setting under its old name is said with the name to use", () => {
  assert.deepEqual(gatePlan({ HOLDERS_MIN_USD: "20", HOLDERS_MIN_USD_FROM: "2026-12-22" }).notes, ["HOLDERS_MIN_USD is in use because GATE_MIN_USD isn't set; set GATE_MIN_USD instead", "HOLDERS_MIN_USD_FROM is in use because GATE_MIN_USD_FROM isn't set; set GATE_MIN_USD_FROM instead"]);
});
