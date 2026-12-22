// The wallet gate's settings (apps/terminal/access/holders.cjs is the gate itself; apps/terminal/access/watch.cjs keeps it told
// of balances).
//
// Two kinds of setting, both kept here so nothing about the rule is spread over the service:
//   - gateSettings(env): the amounts, the test day and the providers, read once when the
//     service starts. A provider's address and key are settings on the service, never in the
//     repository.
//   - Access: which models and tools are free and which are gated. It is a file the team
//     edits (GATE_ACCESS_FILE); it is read again whenever it changes, so switching one needs no
//     release and no restart.
"use strict";

const fs = require("fs");
const { Holders, NEURON_MINT, tokenBalanceAt } = require("./holders.cjs");
const { coveredBy } = require("./watch.cjs");

const KINDS = ["models", "tools"];

const positive = (env, name, fallback) => {
  if (env[name] === undefined || env[name] === "") return fallback;
  const n = Number(env[name]);
  if (!(Number.isFinite(n) && n > 0)) throw new Error(`${name} is a number above zero, not ${env[name]}`);
  return n;
};

function provider(name, env) {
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

const startOf = (env, name) => {
  if (env[name] === undefined || env[name] === "") return null;
  const at = Date.parse(env[name]);
  if (!Number.isFinite(at)) throw new Error(`${name} is a time such as 2026-12-22T14:00:00Z, not ${env[name]}`);
  return at;
};

const named = (env, name, old, notes) => {
  const set = (n) => env[n] !== undefined && env[n] !== "";
  if (set(name) || !set(old)) return name;
  notes.push(`${old} is in use because ${name} isn't set; set ${name} instead`);
  return old;
};

function gateRule(env, notes = []) {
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

/**
 * The gate's settings from the environment `env`: { minNeuron, minUsd, testDay, testDayMs,
 * priceMs, providers: [{ name, rpc, ws }] }. Throws when fewer than two different providers
 * are named, or a setting isn't one.
 */
function gateSettings(env) {
  const names = (env.GATE_PROVIDERS || "").split(",").map((n) => n.trim().toLowerCase()).filter(Boolean);
  if (new Set(names).size < 2) throw new Error(`the gate needs two different Solana providers (GATE_PROVIDERS), and has ${new Set(names).size}`);
  return { ...gateRule(env), providers: [...new Set(names)].map((n) => provider(n, env)) };
}

/**
 * What the service can do with the settings it has: { mode, rule, notes, providers, problem }.
 * "watched": two providers, balances told as they change. "polled": only the old
 * HOLDERS_RPC_URL, asked when a wallet signs in and again while its pass is used, as before the
 * gate. "closed": no provider at all, so no balance is known and gated models and tools stay
 * closed while free ones are served. `problem` says what is missing, without any key. A wrong
 * amount or test-day setting still throws: it is a mistake, not a missing piece.
 */
function gatePlan(env) {
  const notes = [];
  const rule = gateRule(env, notes);
  try {
    return { mode: "watched", rule, notes, providers: gateSettings(env).providers, problem: null };
  } catch (e) {
    if (env.HOLDERS_RPC_URL) return { mode: "polled", rule, notes, providers: [{ name: "holders-rpc", rpc: env.HOLDERS_RPC_URL, ws: null }], problem: `${e.message}; HOLDERS_RPC_URL alone is used, asked when a wallet signs in and while its pass is used` };
    return { mode: "closed", rule, notes, providers: [], problem: `${e.message}; no wallet can be checked, so gated models and tools stay closed` };
  }
}

function parse(text) {
  const doc = JSON.parse(text);
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw new Error("the access file is an object with `models` and `tools`");
  const out = new Map();
  for (const kind of KINDS) {
    const section = doc[kind] === undefined ? {} : doc[kind];
    if (!section || typeof section !== "object" || Array.isArray(section)) throw new Error(`the access file's \`${kind}\` is an object of ids`);
    for (const [id, mode] of Object.entries(section)) {
      if (mode !== "free" && mode !== "gated") throw new Error(`the access file says "${mode}" for ${kind}/${id}: it is free or gated`);
      out.set(`${kind}/${id}`, mode);
    }
  }
  return out;
}

class Access {
  /**
   * `file`: a JSON file { "models": { id: "free" | "gated" }, "tools": { ... } }, or null for
   * none. A file that is wrong when the service starts stops it; one that is wrong later is
   * said (`log`) and the last good one stands.
   */
  constructor(file = null, { log = () => {} } = {}) {
    this.file = file;
    this.log = log;
    this.modes = new Map();
    this.mtime = null;
    if (file) {
      this.mtime = fs.statSync(file).mtimeMs;
      this.modes = parse(fs.readFileSync(file, "utf8"));
    }
  }

  reload() {
    if (!this.file) return;
    let mtime;
    try {
      mtime = fs.statSync(this.file).mtimeMs;
    } catch (e) {
      mtime = null;
    }
    if (mtime === this.mtime || mtime === null) return;
    this.mtime = mtime;
    try {
      this.modes = parse(fs.readFileSync(this.file, "utf8"));
    } catch (e) {
      this.log(`gate: ${this.file} wasn't taken (${e.message}); the last good one stands`);
    }
  }

  /** "free" or "gated" for the model or tool `id` (`kind`: "models" or "tools"); `fallback` when the file doesn't say. */
  of(kind, id, fallback) {
    this.reload();
    return this.modes.get(`${kind}/${id}`) || fallback;
  }
}

/**
 * The gate's Holders (holders.cjs) for `plan` (gatePlan's answer), the same whatever the mode:
 * with no provider every balance lookup fails, so no wallet is let in and the models and tools
 * kept for holders stay closed; with the old RPC alone or two providers, a lookup tries each
 * in turn. `onWatch` and `onChange` tell the feed and the log; `fetch` is for tests.
 */
function holdersFor(plan, { chain, mint = NEURON_MINT, price = null, fetch = globalThis.fetch, seenFile = null, passesFile = null, locksFile = null, onWatch = () => false, onChange = () => {}, log = () => {} }) {
  const { rule } = plan;
  const lookup = async (wallet) => {
    if (!plan.providers.length) throw new Error("no Solana provider is set");
    let failure;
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

module.exports = { gateSettings, gatePlan, holdersFor, Access };
