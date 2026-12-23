import fs from "node:fs";
import { Holders, type HoldersOptions, type Log, NEURON_MINT, type Told, tokenBalanceAt } from "./holders.ts";
import { isObject, messageOf } from "./outside.ts";
import { coveredBy } from "./watch.ts";

const KINDS = ["models", "tools"] as const;

export type Kind = (typeof KINDS)[number];
export type Mode = "free" | "gated";
export type Env = Record<string, string | undefined>;
export type GateRule = { minNeuron: number; minUsd: number; minFrom: number | null; testDay: boolean; testDayMs: number; priceMs: number };
export type SocketProvider = { name: string; rpc: string; ws: string };
export type RpcProvider = { name: string; rpc: string; ws: null };
export type GatePlan = { rule: GateRule; notes: string[] } & (
  | { mode: "watched"; providers: SocketProvider[]; problem: null }
  | { mode: "polled"; providers: RpcProvider[]; problem: string }
  | { mode: "closed"; providers: RpcProvider[]; problem: string }
);

const positive = (env: Env, name: string, fallback: number): number => {
  if (env[name] === undefined || env[name] === "") return fallback;
  const n = Number(env[name]);
  if (!(Number.isFinite(n) && n > 0)) throw new Error(`${name} is a number above zero, not ${env[name]}`);
  return n;
};

function provider(name: string, env: Env): SocketProvider {
  const upper = name.toUpperCase();
  if (!/^[A-Z0-9]+$/.test(upper)) throw new Error(`GATE_PROVIDERS names a provider with letters and digits, not ${name}`);
  let rpc = env[`GATE_${upper}_RPC_URL`];
  let ws = env[`GATE_${upper}_WS_URL`];
  if (name === "helius") {
    const key = env.HELIUS_API_KEY;
    if (!key && !(rpc && ws)) throw new Error("the gate's helius provider needs HELIUS_API_KEY");
    rpc = rpc || `https://mainnet.helius-rpc.com/?api-key=${key}`;
    ws = ws || `wss://mainnet.helius-rpc.com/?api-key=${key}`;
  }
  if (!rpc) throw new Error(`GATE_${upper}_RPC_URL is the address of ${name}'s Solana RPC`);
  if (!ws) throw new Error(`GATE_${upper}_WS_URL is the address of ${name}'s Solana websocket`);
  return { name, rpc, ws };
}

const startOf = (env: Env, name: string): number | null => {
  const text = env[name];
  if (text === undefined || text === "") return null;
  const at = Date.parse(text);
  if (!Number.isFinite(at)) throw new Error(`${name} is a time such as 2026-12-22T14:00:00Z, not ${text}`);
  return at;
};

const named = (env: Env, name: string, old: string, notes: string[]): string => {
  const set = (n: string): boolean => env[n] !== undefined && env[n] !== "";
  if (set(name) || !set(old)) return name;
  notes.push(`${old} is in use because ${name} isn't set; set ${name} instead`);
  return old;
};

function gateRule(env: Env, notes: string[] = []): GateRule {
  const day = env.GATE_TEST_DAY === undefined || env.GATE_TEST_DAY === "" ? "on" : env.GATE_TEST_DAY;
  if (day !== "on" && day !== "off") throw new Error(`GATE_TEST_DAY is on or off, not ${day}`);
  return {
    minNeuron: positive(env, "GATE_MIN_NEURON", 1),
    minUsd: positive(env, named(env, "GATE_MIN_USD", "HOLDERS_MIN_USD", notes), 50),
    minFrom: startOf(env, named(env, "GATE_MIN_USD_FROM", "HOLDERS_MIN_USD_FROM", notes)),
    testDay: day === "on",
    testDayMs: positive(env, "GATE_TEST_DAY_HOURS", 24) * 3600_000,
    priceMs: positive(env, "GATE_PRICE_MINUTES", 10) * 60_000,
  };
}

export function gateSettings(env: Env): GateRule & { providers: SocketProvider[] } {
  const names = (env.GATE_PROVIDERS || "").split(",").map((n) => n.trim().toLowerCase()).filter(Boolean);
  if (new Set(names).size < 2) throw new Error(`the gate needs two different Solana providers (GATE_PROVIDERS), and has ${new Set(names).size}`);
  return { ...gateRule(env), providers: [...new Set(names)].map((n) => provider(n, env)) };
}

export function gatePlan(env: Env): GatePlan {
  const notes: string[] = [];
  const rule = gateRule(env, notes);
  try {
    return { mode: "watched", rule, notes, providers: gateSettings(env).providers, problem: null };
  } catch (e) {
    if (env.HOLDERS_RPC_URL) return { mode: "polled", rule, notes, providers: [{ name: "holders-rpc", rpc: env.HOLDERS_RPC_URL, ws: null }], problem: `${messageOf(e)}; HOLDERS_RPC_URL alone is used, asked when a wallet signs in and while its pass is used` };
    return { mode: "closed", rule, notes, providers: [], problem: `${messageOf(e)}; no wallet can be checked, so gated models and tools stay closed` };
  }
}

function parse(text: string): Map<string, Mode> {
  const doc: unknown = JSON.parse(text);
  if (!isObject(doc)) throw new Error("the access file is an object with `models` and `tools`");
  const out = new Map<string, Mode>();
  for (const kind of KINDS) {
    const section = doc[kind] === undefined ? {} : doc[kind];
    if (!isObject(section)) throw new Error(`the access file's \`${kind}\` is an object of ids`);
    for (const [id, mode] of Object.entries(section)) {
      if (mode !== "free" && mode !== "gated") throw new Error(`the access file says "${mode}" for ${kind}/${id}: it is free or gated`);
      out.set(`${kind}/${id}`, mode);
    }
  }
  return out;
}

export class Access {
  file: string | null;
  log: Log;
  modes = new Map<string, Mode>();
  mtime: number | null = null;

  constructor(file: string | null = null, { log = () => {} }: { log?: Log } = {}) {
    this.file = file;
    this.log = log;
    if (file) {
      this.mtime = fs.statSync(file).mtimeMs;
      this.modes = parse(fs.readFileSync(file, "utf8"));
    }
  }

  reload(): void {
    if (!this.file) return;
    let mtime: number | null;
    try {
      mtime = fs.statSync(this.file).mtimeMs;
    } catch {
      mtime = null;
    }
    if (mtime === this.mtime || mtime === null) return;
    this.mtime = mtime;
    try {
      this.modes = parse(fs.readFileSync(this.file, "utf8"));
    } catch (e) {
      this.log(`gate: ${this.file} wasn't taken (${messageOf(e)}); the last good one stands`);
    }
  }

  of(kind: Kind, id: string, fallback: Mode): Mode {
    this.reload();
    return this.modes.get(`${kind}/${id}`) || fallback;
  }
}

type HoldersForOptions = Pick<HoldersOptions, "chain" | "mint" | "price" | "seenFile" | "passesFile" | "locksFile" | "onWatch" | "onChange" | "log"> & { fetch?: typeof globalThis.fetch };

export function holdersFor(plan: GatePlan, { chain, mint = NEURON_MINT, price = null, fetch = globalThis.fetch, seenFile = null, passesFile = null, locksFile = null, onWatch = () => false, onChange = () => {}, log = () => {} }: HoldersForOptions): Holders {
  const { rule } = plan;
  const lookup = async (wallet: string): Promise<Told> => {
    if (!plan.providers.length) throw new Error("no Solana provider is set");
    let failure: unknown;
    for (const p of plan.providers) {
      try {
        const at = await tokenBalanceAt(p.rpc, wallet, mint, { fetch });
        return { amount: at.amount, slot: at.slot, covered: coveredBy(wallet, mint, at.accounts) };
      } catch (e) {
        failure = e;
      }
    }
    throw failure;
  };
  return new Holders({
    chain,
    mint,
    balance: lookup,
    minUsd: rule.minUsd,
    minFrom: rule.minFrom,
    price,
    testDay: rule.testDay ? { ms: rule.testDayMs, minWhole: rule.minNeuron } : null,
    seenFile,
    passesFile,
    locksFile,
    limits: { priceMs: rule.priceMs },
    onWatch,
    onChange,
    log,
  });
}
