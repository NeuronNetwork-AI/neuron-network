"use strict";

const path = require("path");
const { PublicKey } = require("@solana/web3.js");
const { NEURON_MINT, tokenPrice } = require("./holders.cjs");
const { gatePlan, holdersFor, Access } = require("./gate.cjs");
const { BalanceFeed, wsProvider } = require("./watch.cjs");

const TICK_MS = 5000;

const isAddress = (a) => {
  try {
    return typeof a === "string" && new PublicKey(a).toBase58() === a;
  } catch (_) {
    return false;
  }
};

async function watchBalances(plan, mint, holders, log) {
  const providers = plan.providers.map((p) => wsProvider({ ...p, mint }));
  const watcher = new BalanceFeed({ providers, holders, log });
  await watcher.start();
  setInterval(() => watcher.tick().catch((e) => log(`gate: ${e.message}`)), TICK_MS).unref();
  return watcher;
}

function ruleLine({ plan, mint, priceHost, gatedIds }) {
  const { rule } = plan;
  const token = mint === NEURON_MINT ? "NEURON" : `the token ${mint}`;
  const amount = `${rule.testDay ? `${rule.minNeuron} for ${rule.testDayMs / 3600_000} hours after a wallet first signs in, then ` : ""}at least $${rule.minUsd} of it, priced by ${priceHost}`;
  return `wallet gate for wallets holding ${token} (${amount}), ${plan.mode === "closed" ? "no provider, so gated models stay closed" : `${plan.mode} through ${plan.providers.map((p) => p.name).join(" and ")}`}; gated: ${gatedIds.join(", ") || "none"}`;
}

async function openHolders({ env, mint, priceUrl, priceHost, stateDir, chain, gatedIds, log }) {
  if (!isAddress(mint)) throw new Error(`HOLDERS_MINT is a token's mint address on Solana, not ${mint}`);
  const plan = gatePlan(env);
  if (plan.problem) log(`wallet gate (${plan.mode}): ${plan.problem}`);
  for (const note of plan.notes) log(`wallet gate: ${note}`);
  const kept = (name) => (stateDir ? path.join(stateDir, name) : null);
  let watcher = null;
  const holders = holdersFor(plan, {
    chain,
    mint,
    price: () => tokenPrice(priceUrl, mint),
    seenFile: kept("wallets-seen.txt"),
    passesFile: kept("holder-passes.json"),
    locksFile: kept("holder-locks.json"),
    onWatch: (wallet) => (watcher ? watcher.watch(wallet) : false),
    onChange: (wallet, ok) => log(`gate: a wallet ${ok ? "passes again" : "no longer passes"}`),
    log,
  });
  if (plan.mode === "watched") watcher = await watchBalances(plan, mint, holders, log);
  setInterval(() => holders.reprice().catch((e) => log(`gate: ${e.message}`)), plan.rule.priceMs).unref();
  log(ruleLine({ plan, mint, priceHost, gatedIds: gatedIds() }));
  return { holders, watcher };
}

async function openGate({ env, accessFile, mint, priceUrl, priceHost, stateDir, chain, models, log }) {
  const access = new Access(accessFile, { log });
  const gated = (model) => access.of("models", model.id, model.holders ? "gated" : "free") === "gated";
  const gatedIds = () => models.filter(gated).map((m) => m.id);
  const needed = accessFile || models.some((m) => m.holders === true);
  const { holders, watcher } = needed ? await openHolders({ env, mint, priceUrl, priceHost, stateDir, chain, gatedIds, log }) : { holders: null, watcher: null };
  return {
    access,
    gated,
    holders,
    status: () => (holders ? { ...holders.info(), feed: watcher ? watcher.status() : null } : null),
  };
}

module.exports = { openGate };
