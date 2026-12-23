import path from "node:path";
import { PublicKey } from "@solana/web3.js";
import { Access, type Env, type GatePlan, gatePlan, holdersFor, type SocketProvider } from "./gate.ts";
import { type Holders, type HoldersInfo, type Log, NEURON_MINT, tokenPrice } from "./holders.ts";
import { messageOf } from "./outside.ts";
import { BalanceFeed, type FeedStatus, wsProvider } from "./watch.ts";

const TICK_MS = 5000;

export type GatedModel = { id: string; holders?: boolean };

export type GateOptions = {
  env: Env;
  accessFile: string | null;
  mint: string;
  priceUrl: string;
  priceHost: string;
  stateDir: string | null;
  chain: () => string;
  models: GatedModel[];
  log: Log;
};

export type GateStatus = HoldersInfo & { feed: FeedStatus | null };

export type WalletGate = {
  access: Access;
  gated: (model: GatedModel) => boolean;
  holders: Holders | null;
  status: () => GateStatus | null;
};

const isAddress = (a: unknown): boolean => {
  try {
    return typeof a === "string" && new PublicKey(a).toBase58() === a;
  } catch {
    return false;
  }
};

async function watchBalances(plan: { providers: SocketProvider[] }, mint: string, holders: Holders, log: Log): Promise<BalanceFeed> {
  const providers = plan.providers.map((p) => wsProvider({ ...p, mint }));
  const watcher = new BalanceFeed({ providers, holders, log });
  await watcher.start();
  setInterval(() => watcher.tick().catch((e: unknown) => log(`gate: ${messageOf(e)}`)), TICK_MS).unref();
  return watcher;
}

function ruleLine({ plan, mint, priceHost, gatedIds }: { plan: GatePlan; mint: string; priceHost: string; gatedIds: string[] }): string {
  const { rule } = plan;
  const token = mint === NEURON_MINT ? "NEURON" : `the token ${mint}`;
  const amount = `${rule.testDay ? `${rule.minNeuron} for ${rule.testDayMs / 3600_000} hours after a wallet first signs in, then ` : ""}at least $${rule.minUsd} of it, priced by ${priceHost}`;
  return `wallet gate for wallets holding ${token} (${amount}), ${plan.mode === "closed" ? "no provider, so gated models stay closed" : `${plan.mode} through ${plan.providers.map((p) => p.name).join(" and ")}`}; gated: ${gatedIds.join(", ") || "none"}`;
}

async function openHolders({ env, mint, priceUrl, priceHost, stateDir, chain, gatedIds, log }: Omit<GateOptions, "accessFile" | "models"> & { gatedIds: () => string[] }): Promise<{ holders: Holders; watcher: BalanceFeed | null }> {
  if (!isAddress(mint)) throw new Error(`HOLDERS_MINT is a token's mint address on Solana, not ${mint}`);
  const plan = gatePlan(env);
  if (plan.problem) log(`wallet gate (${plan.mode}): ${plan.problem}`);
  for (const note of plan.notes) log(`wallet gate: ${note}`);
  const kept = (name: string): string | null => (stateDir ? path.join(stateDir, name) : null);
  let watcher: BalanceFeed | null = null;
  const holders = holdersFor(plan, {
    chain,
    mint,
    price: () => tokenPrice(priceUrl, mint),
    seenFile: kept("wallets-seen.txt"),
    passesFile: kept("holder-passes.json"),
    locksFile: kept("holder-locks.json"),
    onWatch: (wallet) => (watcher ? watcher.watch(wallet) : false),
    onChange: (_wallet, ok) => log(`gate: a wallet ${ok ? "passes again" : "no longer passes"}`),
    log,
  });
  if (plan.mode === "watched") watcher = await watchBalances(plan, mint, holders, log);
  setInterval(() => holders.reprice().catch((e: unknown) => log(`gate: ${messageOf(e)}`)), plan.rule.priceMs).unref();
  log(ruleLine({ plan, mint, priceHost, gatedIds: gatedIds() }));
  return { holders, watcher };
}

export async function openGate({ env, accessFile, mint, priceUrl, priceHost, stateDir, chain, models, log }: GateOptions): Promise<WalletGate> {
  const access = new Access(accessFile, { log });
  const gated = (model: GatedModel): boolean => access.of("models", model.id, model.holders ? "gated" : "free") === "gated";
  const gatedIds = (): string[] => models.filter(gated).map((m) => m.id);
  const needed = accessFile || models.some((m) => m.holders === true);
  const { holders, watcher } = needed ? await openHolders({ env, mint, priceUrl, priceHost, stateDir, chain, gatedIds, log }) : { holders: null, watcher: null };
  return {
    access,
    gated,
    holders,
    status: () => (holders ? { ...holders.info(), feed: watcher ? watcher.status() : null } : null),
  };
}
