import { HOUR_MS, MINUTE_MS } from "./limits.ts";
import { messageOf } from "./outside.ts";

const PROVIDER_NAME = /^[A-Z0-9]+$/;

export type Env = Record<string, string | undefined>;
export type GateRule = { minNeuron: number; minUsd: number; minFrom: number | null; testDay: boolean; testDayMs: number; priceMs: number };
export type WatchedProvider = { name: string; rpc: string; ws: string };
export type PolledProvider = { name: string; rpc: string; ws: null };
export type GatePlan = { rule: GateRule; notes: string[] } & (
  | { mode: "watched"; providers: WatchedProvider[]; problem: null }
  | { mode: "polled"; providers: PolledProvider[]; problem: string }
  | { mode: "closed"; providers: []; problem: string }
);

const valueOf = (env: Env, name: string): string | null => env[name] || null;

function positive(env: Env, name: string, fallback: number): number {
  const text = valueOf(env, name);
  if (text === null) return fallback;
  const n = Number(text);
  if (!(Number.isFinite(n) && n > 0)) throw new Error(`${name} is a number above zero, not ${text}`);
  return n;
}

function timeOf(env: Env, name: string): number | null {
  const text = valueOf(env, name);
  if (text === null) return null;
  const at = Date.parse(text);
  if (!Number.isFinite(at)) throw new Error(`${name} is a time such as 2026-12-22T14:00:00Z, not ${text}`);
  return at;
}

function isOn(env: Env, name: string): boolean {
  const text = valueOf(env, name) ?? "on";
  if (text !== "on" && text !== "off") throw new Error(`${name} is on or off, not ${text}`);
  return text === "on";
}

function nameInUse(env: Env, name: string, old: string, notes: string[]): string {
  if (valueOf(env, name) !== null || valueOf(env, old) === null) return name;
  notes.push(`${old} is in use because ${name} isn't set; set ${name} instead`);
  return old;
}

function gateRule(env: Env, notes: string[]): GateRule {
  const testDay = isOn(env, "GATE_TEST_DAY");
  return {
    minNeuron: positive(env, "GATE_MIN_NEURON", 1),
    minUsd: positive(env, nameInUse(env, "GATE_MIN_USD", "HOLDERS_MIN_USD", notes), 50),
    minFrom: timeOf(env, nameInUse(env, "GATE_MIN_USD_FROM", "HOLDERS_MIN_USD_FROM", notes)),
    testDay,
    testDayMs: positive(env, "GATE_TEST_DAY_HOURS", 24) * HOUR_MS,
    priceMs: positive(env, "GATE_PRICE_MINUTES", 10) * MINUTE_MS,
  };
}

function providerNamed(name: string, env: Env): WatchedProvider {
  const upper = name.toUpperCase();
  if (!PROVIDER_NAME.test(upper)) throw new Error(`GATE_PROVIDERS names a provider with letters and digits, not ${name}`);
  let rpc = valueOf(env, `GATE_${upper}_RPC_URL`);
  let ws = valueOf(env, `GATE_${upper}_WS_URL`);
  if (name === "helius" && !(rpc && ws)) {
    const key = valueOf(env, "HELIUS_API_KEY");
    if (!key) throw new Error("the gate's helius provider needs HELIUS_API_KEY");
    rpc ??= `https://mainnet.helius-rpc.com/?api-key=${key}`;
    ws ??= `wss://mainnet.helius-rpc.com/?api-key=${key}`;
  }
  if (!rpc) throw new Error(`GATE_${upper}_RPC_URL is the address of ${name}'s Solana RPC`);
  if (!ws) throw new Error(`GATE_${upper}_WS_URL is the address of ${name}'s Solana websocket`);
  return { name, rpc, ws };
}

function watchedProviders(env: Env): WatchedProvider[] {
  const names = new Set((env.GATE_PROVIDERS ?? "").split(",").map((name) => name.trim().toLowerCase()).filter(Boolean));
  if (names.size < 2) throw new Error(`the gate needs two different Solana providers (GATE_PROVIDERS), and has ${names.size}`);
  return [...names].map((name) => providerNamed(name, env));
}

export function gatePlan(env: Env): GatePlan {
  const notes: string[] = [];
  const rule = gateRule(env, notes);
  try {
    return { mode: "watched", rule, notes, providers: watchedProviders(env), problem: null };
  } catch (e) {
    const old = valueOf(env, "HOLDERS_RPC_URL");
    if (old) return { mode: "polled", rule, notes, providers: [{ name: "holders-rpc", rpc: old, ws: null }], problem: `${messageOf(e)}; HOLDERS_RPC_URL alone is used, asked when a wallet signs in and while its pass is used` };
    return { mode: "closed", rule, notes, providers: [], problem: `${messageOf(e)}; no wallet can be checked, so gated models and tools stay closed` };
  }
}
