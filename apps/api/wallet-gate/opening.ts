import path from "node:path";
import { PublicKey } from "@solana/web3.js";
import { Access } from "./access-file.ts";
import { BalanceFeed, type FeedStatus } from "./balance-feed.ts";
import { Holders, type HoldersInfo, type HoldersOptions } from "./holders.ts";
import { HOUR_MS } from "./limits.ts";
import { type Fetch, type Log, messageOf } from "./outside.ts";
import { type Env, type GatePlan, gatePlan } from "./settings.ts";
import { readFromFirstToAnswer } from "./solana-balance.ts";
import { NEURON_MINT } from "./token-accounts.ts";
import { tokenPrice } from "./token-price.ts";
import { websocketProvider } from "./websocket-provider.ts";

const TICK_MS = 5000;

export type GatedModel = { id: string; holders?: boolean };

type Opening = {
  env: Env;
  mint: string;
  priceUrl: string;
  priceHost: string;
  stateDir: string | null;
  site: string;
  chain: () => string;
  log: Log;
};

export type GateOptions = Opening & { accessFile: string | null; models: GatedModel[] };
export type GateStatus = HoldersInfo & { feed: FeedStatus | null };
export type WalletGate = {
  access: Access;
  gated: (model: GatedModel) => boolean;
  holders: Holders | null;
  status: () => GateStatus | null;
};

const isAddress = (text: string): boolean => {
  try {
    return new PublicKey(text).toBase58() === text;
  } catch {
    return false;
  }
};

function repeat(everyMs: number, work: () => Promise<void>, log: Log): void {
  setInterval(() => work().catch((e: unknown) => log(`gate: ${messageOf(e)}`)), everyMs).unref();
}

type PlannedOptions = Omit<HoldersOptions, "balance" | "minUsd" | "minFrom" | "testDay" | "limits"> & { mint: string; fetch?: Fetch };

export function holdersFor({ rule, providers }: GatePlan, { fetch = globalThis.fetch, ...options }: PlannedOptions): Holders {
  const { mint } = options;
  return new Holders({
    ...options,
    balance: (wallet) => readFromFirstToAnswer(providers, { wallet, mint, fetch }),
    minUsd: rule.minUsd,
    minFrom: rule.minFrom,
    testDay: rule.testDay ? { ms: rule.testDayMs, minWhole: rule.minNeuron } : null,
    limits: { priceMs: rule.priceMs },
  });
}

function ruleLine({ plan, mint, priceHost, gatedIds }: { plan: GatePlan; mint: string; priceHost: string; gatedIds: string[] }): string {
  const { rule, mode, providers } = plan;
  const token = mint === NEURON_MINT ? "NEURON" : `the token ${mint}`;
  const testDay = rule.testDay ? `${rule.minNeuron} for ${rule.testDayMs / HOUR_MS} hours after a wallet first signs in, then ` : "";
  const through = mode === "closed" ? "no provider, so gated models stay closed" : `${mode} through ${providers.map(({ name }) => name).join(" and ")}`;
  return `wallet gate for wallets holding ${token} (${testDay}at least $${rule.minUsd} of it, priced by ${priceHost}), ${through}; gated: ${gatedIds.join(", ") || "none"}`;
}

async function openHolders({ env, mint, priceUrl, priceHost, stateDir, site, chain, gatedIds, log }: Opening & { gatedIds: () => string[] }): Promise<{ holders: Holders; feed: BalanceFeed | null }> {
  if (!isAddress(mint)) throw new Error(`HOLDERS_MINT is a token's mint address on Solana, not ${mint}`);
  const plan = gatePlan(env);
  if (plan.problem) log(`wallet gate (${plan.mode}): ${plan.problem}`);
  for (const note of plan.notes) log(`wallet gate: ${note}`);
  const kept = (name: string): string | null => (stateDir ? path.join(stateDir, name) : null);
  let feed: BalanceFeed | null = null;
  const holders = holdersFor(plan, {
    site,
    chain,
    mint,
    price: () => tokenPrice(priceUrl, mint),
    seenFile: kept("wallets-seen.txt"),
    passesFile: kept("holder-passes.json"),
    locksFile: kept("holder-locks.json"),
    onWatch: (wallet) => feed?.watch(wallet) ?? false,
    onChange: (_wallet, ok) => log(`gate: a wallet ${ok ? "passes again" : "no longer passes"}`),
    log,
  });
  if (plan.mode === "watched") feed = await openFeed(plan.providers.map((provider) => websocketProvider({ ...provider, mint })), holders, log);
  repeat(plan.rule.priceMs, () => holders.reprice(), log);
  log(ruleLine({ plan, mint, priceHost, gatedIds: gatedIds() }));
  return { holders, feed };
}

async function openFeed(providers: ReturnType<typeof websocketProvider>[], holders: Holders, log: Log): Promise<BalanceFeed> {
  const feed = new BalanceFeed({ providers, holders, log });
  await feed.start();
  repeat(TICK_MS, () => feed.tick(), log);
  return feed;
}

export async function openGate({ accessFile, models, ...opening }: GateOptions): Promise<WalletGate> {
  const access = new Access(accessFile, { log: opening.log });
  const gated = (model: GatedModel): boolean => access.of("models", model.id, model.holders ? "gated" : "free") === "gated";
  const isNeeded = accessFile || models.some((model) => model.holders === true);
  if (!isNeeded) return { access, gated, holders: null, status: () => null };
  const { holders, feed } = await openHolders({ ...opening, gatedIds: () => models.filter(gated).map(({ id }) => id) });
  return { access, gated, holders, status: () => ({ ...holders.info(), feed: feed?.status() ?? null }) };
}
