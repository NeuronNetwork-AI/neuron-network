// Collects real Solana mainnet transactions for the transfer judge: drains (from the public
// drainer addresses in seeds.json) and ordinary transactions (from wallets sampled out of
// recent blocks). It only reads: nothing is sent or signed.
//
//   node packages/model/judge/transfers/collect.ts drains [--cap 3000]
//   node packages/model/judge/transfers/collect.ts normal [--blocks 12] [--wallets 600] [--per 8]
//   node packages/model/judge/transfers/collect.ts report
//
// Needs HELIUS_API_KEY in the environment (or RPC_URL). The key never appears in output.
// Everything lands in packages/model/judge/transfers/data/ (git-ignored):
//   txs-*.jsonl    every transaction read, as the RPC gave it (jsonParsed): the cache
//   drains.jsonl   the drains found: signature, family, seed, the wallet that lost value
//   normal.jsonl   the ordinary transactions: signature, wallet
//   sampled.json   the wallets sampled for ordinary transactions and why others were skipped
//
// A drain here is a successful transaction whose fee payer is not one of the drainer
// addresses, that lost the fee payer SOL or tokens (beyond the fee), and in which one of
// the drainer addresses gained SOL or tokens.

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { found, isCommand, messageOf, nextArg } from "../../scripts/options.ts";

type Seeds = { families: { family: string; addresses: Record<string, string> }[] };
type TokenBalance = { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string } };
type InstructionInfo = { source?: string; destination?: string; authority?: string; multisigAuthority?: string; account?: string; owner?: string; newAuthority?: string | null };
export type Instruction = { program?: string; programId: string; parsed?: { type: string; info: InstructionInfo } };
export type Tx = {
  slot: number;
  blockTime: number;
  transactionIndex: number;
  meta: { err: unknown; fee: number; preBalances: number[]; postBalances: number[]; preTokenBalances?: TokenBalance[]; postTokenBalances?: TokenBalance[]; innerInstructions?: { instructions: Instruction[] }[] };
  transaction: { signatures: string[]; message: { accountKeys: (string | { pubkey: string; signer?: boolean })[]; instructions: Instruction[] } };
};
export type Cache = Map<string, Tx | null>;
type Signature = { signature: string; err: unknown; blockTime?: number | null };
type Amounts = Map<string, bigint>;
type Flows = { payer: string; signers: string[]; keys: string[]; sol: Amounts; tok: Map<string, Amounts>; preSol: Amounts; preTok: Map<string, Amounts> };
export type Parts = { signed: boolean; gainers: string[]; lostTo: string[]; solPm: number; tokPm: number; emptied: number };
type Drain = { why: string } | { why?: undefined; wallet: string; assets: string[]; to: string[] };
export type DrainRow = { sig: string; family: string | undefined; seeds: string[]; wallet: string; payer: string; assets: string[]; time: number; slot: number };
export type NormalRow = { sig: string; wallet: string; time: number; slot: number };
type Block = { blockHeight: number; transactions: { meta: { err: unknown }; transaction: { accountKeys: { pubkey: string }[]; signatures: string[] } }[] };
type WalletGroup = { key: string; wallet: string; lt: number; first: number; sigs: string[] };
type DrainGroup = WalletGroup & { label: "drain"; last: number };
export type HistoryGroup = DrainGroup | (WalletGroup & { label: "normal" });
export type PastTx = Parts & { sig: string; slot: number; idx: number; time: number };
export type HistoryRow = { key: string; wallet: string; label: HistoryGroup["label"]; sigs: string[]; txs: PastTx[] };

export const DIR = path.join(import.meta.dirname, "data");
export const SEEDS: Seeds = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "seeds.json"), "utf8"));
const KEY = process.env.HELIUS_API_KEY || "";
const URL_ = process.env.RPC_URL || `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const RPS = Number(process.env.RPS || 8);

const hide = (s: unknown) => (KEY ? String(s).split(KEY).join("***") : String(s));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- the RPC, at most RPS calls a second ---------------------------------------------------
let nextAt = 0;
async function rpc<Result>(method: string, params: unknown[]): Promise<Result> {
  for (let tries = 1; ; tries++) {
    const now = Date.now();
    const at = Math.max(now, nextAt);
    nextAt = at + 1000 / RPS;
    if (at > now) await sleep(at - now);
    try {
      const r = await fetch(URL_, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}`);
      const j = (await r.json()) as { result: Result; error?: unknown };
      if (j.error) throw new Error(`${method}: ${JSON.stringify(j.error)}`);
      return j.result;
    } catch (e) {
      if (tries >= 6) throw new Error(hide(messageOf(e)));
      await sleep(1000 * tries);
    }
  }
}

async function pool<Item>(items: Item[], n: number, fn: (item: Item) => Promise<void>): Promise<void> {
  let i = 0;
  const workers = Array.from({ length: n }, async () => {
    while (i < items.length) {
      await fn(items[i++] as Item);
    }
  });
  await Promise.all(workers);
}

// ---- the cache of transactions -----------------------------------------------------------
// One file per command, so two commands can read at once without sharing a file.
const TXS = path.join(DIR, `txs-${process.argv[2] || "other"}.jsonl`);
export async function loadCache(): Promise<Cache> {
  const have: Cache = new Map();
  if (!fs.existsSync(DIR)) return have;
  for (const name of fs.readdirSync(DIR).filter((n) => /^txs.*\.jsonl$/.test(n))) {
    const rl = readline.createInterface({ input: fs.createReadStream(path.join(DIR, name)) });
    for await (const line of rl) {
      if (!line) continue;
      try {
        const { sig, tx } = JSON.parse(line);
        if (tx) have.set(sig, tx);
      } catch {
        // a line cut short by a stopped run: read again next time
      }
    }
  }
  return have;
}
async function getTxs(sigs: string[], cache: Cache, label: string): Promise<void> {
  const want = sigs.filter((s) => !cache.has(s));
  const out = fs.createWriteStream(TXS, { flags: "a" });
  let done = 0;
  await pool(want, RPS, async (sig) => {
    const tx = await rpc<Tx | null>("getTransaction", [sig, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" }]);
    cache.set(sig, tx);
    out.write(JSON.stringify({ sig, tx }) + "\n");
    if (++done % 500 === 0) console.error(`  ${label}: ${done} of ${want.length} read`);
  });
  await new Promise<void>((r) => out.end(r));
}

async function signatures(addr: string, cap: number): Promise<Signature[]> {
  let all: Signature[] = [];
  let before: string | undefined;
  for (;;) {
    const page = await rpc<Signature[]>("getSignaturesForAddress", [addr, { limit: 1000, before }]);
    all = all.concat(page);
    if (page.length < 1000 || all.length >= cap) break;
    before = page[page.length - 1]?.signature;
  }
  return all.slice(0, cap);
}

// ---- who gained and lost what in a transaction --------------------------------------------
const lamportsAt = (balances: number[], i: number): bigint => BigInt(balances[i] as number);

function amountsOf(owners: Map<string, Amounts>, owner: string): Amounts {
  const amounts = owners.get(owner) ?? new Map<string, bigint>();
  owners.set(owner, amounts);
  return amounts;
}

/** The fee payer, the signers, and each owner's holdings before the transaction and change in
 *  SOL (lamports, fee added back for the payer) and in each token (raw amounts), from the
 *  transaction's own balances. A token account's lamports (its deposit) count for its owner. */
export function flows(tx: Tx): Flows {
  const msgKeys = tx.transaction.message.accountKeys;
  const keys = msgKeys.map((k) => (typeof k === "string" ? k : k.pubkey));
  const signers = msgKeys.flatMap((k) => (typeof k !== "string" && k.signer ? [k.pubkey] : []));
  const payer = keys[0] as string;
  const meta = tx.meta;
  const add = (m: Amounts, k: string, v: bigint) => m.set(k, (m.get(k) || 0n) + v);
  const tokenOwnerAt = new Map<number, string>();
  for (const b of meta.preTokenBalances || []) if (b.owner) tokenOwnerAt.set(b.accountIndex, b.owner);
  for (const b of meta.postTokenBalances || []) if (b.owner && !tokenOwnerAt.has(b.accountIndex)) tokenOwnerAt.set(b.accountIndex, b.owner);
  const sol: Amounts = new Map();
  const preSol: Amounts = new Map();
  keys.forEach((k, i) => {
    const owner = tokenOwnerAt.get(i) || k;
    add(preSol, owner, lamportsAt(meta.preBalances, i));
    const d = lamportsAt(meta.postBalances, i) - lamportsAt(meta.preBalances, i);
    if (d !== 0n) add(sol, owner, d);
  });
  add(sol, payer, BigInt(meta.fee));
  const tok = new Map<string, Amounts>(); // owner -> mint -> delta
  const preTok = new Map<string, Amounts>(); // owner -> mint -> amount before
  const side = (list: TokenBalance[] | undefined, sign: bigint) => {
    for (const b of list || []) {
      if (!b.owner) continue;
      add(amountsOf(tok, b.owner), b.mint, sign * BigInt(b.uiTokenAmount.amount));
      if (sign < 0n) add(amountsOf(preTok, b.owner), b.mint, BigInt(b.uiTokenAmount.amount));
    }
  };
  side(meta.preTokenBalances, -1n);
  side(meta.postTokenBalances, 1n);
  return { payer, signers, keys, sol, tok, preSol, preTok };
}

/** What `tx` did to `wallet`, in the few numbers its history keeps: whether the wallet
 *  signed it, who gained anything (SOL or a token, the wallet aside), who got what the wallet
 *  lost, and how much it lost (per mille of its SOL and of its most-lost token, and how many
 *  tokens it emptied). */
export function partsOf(tx: Tx, wallet: string): Parts {
  const f = flows(tx);
  const gainers = new Set<string>();
  for (const [o, v] of f.sol) if (o !== wallet && v > 0n) gainers.add(o);
  for (const [o, m] of f.tok) if (o !== wallet) for (const [, v] of m) if (v > 0n) gainers.add(o);
  const solOut = -(f.sol.get(wallet) || 0n);
  const preSol = f.preSol.get(wallet) || 0n;
  const toks = [...(f.tok.get(wallet) || [])].filter(([, d]) => d < 0n);
  const held = (m: string) => f.preTok.get(wallet)?.get(m) || 0n;
  let tokPm = 0n, emptied = 0;
  for (const [m, d] of toks) {
    const h = held(m);
    if (h <= 0n) continue;
    if ((-d * 1000n) / h > tokPm) tokPm = (-d * 1000n) / h;
    if (-d >= h) emptied++;
  }
  const lostTo = new Set<string>();
  if (solOut > 0n) for (const [o, v] of f.sol) if (o !== wallet && v > 0n) lostTo.add(o);
  for (const [m] of toks) for (const [o, mm] of f.tok) if (o !== wallet && (mm.get(m) || 0n) > 0n) lostTo.add(o);
  return {
    signed: f.signers.includes(wallet),
    gainers: [...gainers],
    lostTo: [...lostTo],
    solPm: preSol > 0n && solOut > 0n ? Number((solOut * 1000n) / preSol) : 0,
    tokPm: Number(tokPm),
    emptied,
  };
}

const MIN_SOL = 100_000n; // lamports: a smaller SOL loss is dust, never a drain

/** Whether `f` drains one of its signers into the drainer addresses in `roles` (address ->
 *  role from seeds.json). The signer (not a drainer address) lost at least half of something
 *  it held: its SOL (at least MIN_SOL), or a token. That went to at most three others, and
 *  either drainer addresses that aren't operators took at least half of it, or an operator
 *  took a cut (3 to 50%) while someone else took the rest, the way a drainer-as-a-service
 *  splits a drain. Not a drain: an operator alone (its own money, or a gift), a drainer
 *  address that got only dust (address-poisoning spam), or several signers paying drainer
 *  addresses at once (a drainer sweeping its own wallets). Returns the signer, what it lost
 *  and who got it, or the reason it isn't a drain. */
export function drainOf(f: Flows, roles: Map<string, string>): Drain {
  const operator = (a: string) => /operator|platform/.test(roles.get(a) || "");
  const gainOf = (o: string, asset: string) => (asset === "SOL" ? f.sol.get(o) || 0n : f.tok.get(o)?.get(asset) || 0n);
  const payers = f.signers.filter((w) => !roles.has(w) && [...roles.keys()].some((a) => gainOf(a, "SOL") > 0n || [...(f.tok.get(w) || [])].some(([m, d]) => d < 0n && gainOf(a, m) > 0n)) && ((f.sol.get(w) || 0n) < 0n || [...(f.tok.get(w) || [])].some(([, d]) => d < 0n)));
  if (payers.length > 1) return { why: "several signers paid drainer addresses (a sweep)" };
  let why = "no signer lost half of anything";
  for (const w of f.signers) {
    if (roles.has(w)) {
      why = "signed by a drainer address";
      continue;
    }
    const lostAssets: [asset: string, lost: bigint][] = [];
    const solLost = -(f.sol.get(w) || 0n);
    if (solLost >= MIN_SOL && solLost * 2n >= (f.preSol.get(w) || 0n)) lostAssets.push(["SOL", solLost]);
    for (const [mint, d] of f.tok.get(w) || []) {
      const held = f.preTok.get(w)?.get(mint) || 0n;
      if (d < 0n && -d * 2n >= held) lostAssets.push([mint, -d]);
    }
    if (!lostAssets.length) continue;
    const to = new Set<string>();
    for (const [asset] of lostAssets) {
      if (asset === "SOL") for (const [o, v] of f.sol) if (o !== w && v > 0n) to.add(o);
      if (asset !== "SOL") for (const [o, m] of f.tok) if (o !== w && (m.get(asset) || 0n) > 0n) to.add(o);
    }
    if (to.size > 3) {
      why = "spread over more than three recipients";
      continue;
    }
    // Shares, per asset lost, in hundredths.
    const pct = (sum: bigint, lostAmt: bigint) => Number((sum * 100n) / lostAmt);
    const direct = lostAssets.some(([asset, l]) => pct([...to].filter((o) => roles.has(o) && !operator(o)).reduce((x, o) => x + gainOf(o, asset), 0n), l) >= 50);
    const split = to.size >= 2 && lostAssets.some(([asset, l]) => {
      const cut = pct([...to].filter(operator).reduce((x, o) => x + gainOf(o, asset), 0n), l);
      return cut >= 3 && cut <= 50;
    });
    if (direct || split) return { wallet: w, assets: lostAssets.map(([a]) => a), to: [...to] };
    why = [...to].some((o) => roles.has(o)) ? "drainer addresses got too little of it (dust, or an operator alone)" : "no drainer address got it";
  }
  return { why };
}
const gained = (f: Flows, owner: string) => (f.sol.get(owner) || 0n) > 0n || [...(f.tok.get(owner)?.values() ?? [])].some((v) => v > 0n);

// ---- drains -------------------------------------------------------------------------------
async function drains() {
  const cap = Number(nextArg("cap", 3000));
  const cache = await loadCache();
  const seedFamily = new Map<string, string>();
  for (const f of SEEDS.families) for (const a of Object.keys(f.addresses)) seedFamily.set(a, f.family);
  const roles = new Map<string, string>();
  for (const fam of SEEDS.families) for (const [a, role] of Object.entries(fam.addresses)) roles.set(a, role);
  const cluster = roles;
  const kept = new Map<string, DrainRow>(); // sig -> record
  const why: Record<string, number> = {};
  const only = nextArg("only", null);
  for (const [seed, family] of seedFamily) {
    if (only && seed !== only) continue;
    const sigs = (await signatures(seed, cap)).filter((s) => s.err === null).map((s) => s.signature);
    await getTxs(sigs, cache, seed.slice(0, 8));
    let n = 0;
    for (const sig of sigs) {
      const tx = cache.get(sig);
      if (!tx || tx.meta.err) continue;
      const f = flows(tx);
      const d = drainOf(f, roles);
      if (d.why !== undefined) {
        why[d.why] = (why[d.why] || 0) + 1;
        continue;
      }
      const seeds = d.to.filter((a) => cluster.has(a));
      if (!kept.has(sig)) kept.set(sig, { sig, family: seedFamily.get(seeds[0] ?? ""), seeds, wallet: d.wallet, payer: f.payer, assets: d.assets, time: tx.blockTime, slot: tx.slot });
      n++;
    }
    console.error(`${family.padEnd(18)} ${seed}  ${sigs.length} transactions, ${n} drains`);
  }
  fs.writeFileSync(path.join(DIR, "drains.jsonl"), [...kept.values()].map((r) => JSON.stringify(r)).join("\n") + "\n");
  console.log(`${kept.size} drains kept; set aside: ${JSON.stringify(why)}`);
}

// ---- ordinary transactions ------------------------------------------------------------------
const VOTE = "Vote111111111111111111111111111111111111111";
async function normal() {
  const nBlocks = Number(nextArg("blocks", 12));
  const nWallets = Number(nextArg("wallets", 600));
  const per = Number(nextArg("per", 8));
  const cache = await loadCache();
  const drainerAddrs = new Set(SEEDS.families.flatMap((f) => Object.keys(f.addresses)));
  // Blocks spread over about the last week, or over --from-slot..--to-slot (an earlier
  // stretch: then each wallet's transactions are the ones up to its transaction in the block,
  // not its latest).
  const tip = await rpc<number>("getSlot", [{ commitment: "finalized" }]);
  const to = Number(nextArg("to-slot", tip));
  const from = Number(nextArg("from-slot", tip - 7 * 24 * 3600 * 2.5));
  const past = nextArg("to-slot", null) !== null;
  const tag = nextArg("tag", "recent");
  const payers = new Map<string, number>();
  const inBlock = new Map<string, string>(); // payer -> its signature in the block
  for (let b = 0; b < nBlocks; b++) {
    const slot = to - Math.floor(((to - from) * (b + 0.5)) / nBlocks);
    let block: Block | null = null;
    for (let s = slot; !block && s > slot - 20; s--) {
      try {
        block = await rpc<Block | null>("getBlock", [s, { transactionDetails: "accounts", rewards: false, maxSupportedTransactionVersion: 1, commitment: "finalized" }]);
      } catch (e) {
        if (!/skipped|not available|missing/i.test((e as Error).message)) throw e;
      }
    }
    if (!block) continue;
    for (const t of block.transactions) {
      if (t.meta.err) continue;
      const keys = t.transaction.accountKeys;
      if (keys.some((k) => k.pubkey === VOTE)) continue;
      const payer = found(keys[0]).pubkey;
      payers.set(payer, (payers.get(payer) || 0) + 1);
      inBlock.set(payer, t.transaction.signatures[0] as string);
    }
    console.error(`  block ${block.blockHeight}: ${payers.size} payers so far`);
  }
  // One transaction in a block is a person or a quiet bot; many is a busy bot: skip those.
  const candidates = [...payers].filter(([p, n]) => n === 1 && !drainerAddrs.has(p)).map(([p]) => p);
  shuffle(candidates, 7);
  const sampled: { wallet: string; txs: number }[] = [];
  const skipped: Record<string, number> = {};
  const normalOut: NormalRow[] = [];
  const txOf = (sig: string) => found(cache.get(sig));
  for (const w of candidates) {
    if (sampled.length >= nWallets) break;
    const sigs: Signature[] = past ? [{ signature: inBlock.get(w) as string, err: null }, ...(await rpc<Signature[]>("getSignaturesForAddress", [w, { limit: 99, before: inBlock.get(w) }]))] : await rpc<Signature[]>("getSignaturesForAddress", [w, { limit: 100 }]);
    const ok = sigs.filter((s) => s.err === null);
    const times = ok.map((s) => s.blockTime).filter((time): time is number => Boolean(time));
    // A wallet with 100 transactions inside a day is a bot (or trades like one).
    if (ok.length >= 100 && Math.max(...times) - Math.min(...times) < 86400) {
      skipped["100 transactions within a day"] = (skipped["100 transactions within a day"] || 0) + 1;
      continue;
    }
    // Its own transactions only: the ones it signed and paid for.
    const pick = ok.slice(0, per * 3).map((s) => s.signature);
    await getTxs(pick, cache, w.slice(0, 8));
    const mine = pick.filter((s) => cache.get(s) && flows(txOf(s)).payer === w && !txOf(s).meta.err).slice(0, per);
    if (!mine.length) {
      skipped["signed none of its recent transactions"] = (skipped["signed none of its recent transactions"] || 0) + 1;
      continue;
    }
    // Never a transaction that paid a known drainer.
    const clean = mine.filter((s) => ![...drainerAddrs].some((a) => gained(flows(txOf(s)), a)));
    sampled.push({ wallet: w, txs: clean.length });
    for (const s of clean) normalOut.push({ sig: s, wallet: w, time: txOf(s).blockTime, slot: txOf(s).slot });
    if (sampled.length % 50 === 0) console.error(`  ${sampled.length} wallets, ${normalOut.length} transactions`);
  }
  const suffix = tag === "recent" ? "" : `-${tag}`;
  fs.writeFileSync(path.join(DIR, `normal${suffix}.jsonl`), normalOut.map((r) => JSON.stringify(r)).join("\n") + "\n");
  fs.writeFileSync(path.join(DIR, `sampled${suffix}.json`), JSON.stringify({ from, to, blocks: nBlocks, payers: payers.size, candidates: candidates.length, sampled, skipped }, null, 1));
  console.log(`${normalOut.length} ordinary transactions from ${sampled.length} wallets; skipped: ${JSON.stringify(skipped)}`);
}

function shuffle<Item>(a: Item[], seed: number): void {
  let s = seed;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j] as Item, a[i] as Item];
  }
}

// ---- history: what each wallet did before -------------------------------------------------
// For each drain victim (once per session of drains, an hour's gap starting a new one) and each
// ordinary wallet, the transactions before the ones scored, read with Helius's
// getTransactionsForAddress (up to 100 full transactions a call). Pages are read until 50
// transactions the wallet signed come before the earliest one scored, or 3 pages. Only what
// partsOf keeps is stored (data/history.jsonl), not the transactions.
const HISTORY_SIGNED = 50;
export function readJsonl<Row>(name: string): Row[] {
  const p = path.join(DIR, name);
  return fs.existsSync(p) ? fs.readFileSync(p, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
}
function under<Item>(groups: Map<string, Item[]>, key: string): Item[] {
  const list = groups.get(key) ?? [];
  groups.set(key, list);
  return list;
}
export function historyGroups(): HistoryGroup[] {
  const groups: HistoryGroup[] = [];
  const byWallet = new Map<string, DrainRow[]>();
  for (const d of readJsonl<DrainRow>("drains.jsonl")) under(byWallet, d.wallet).push(d);
  for (const [wallet, ds] of byWallet) {
    ds.sort((a, b) => a.slot - b.slot);
    let cur: DrainGroup | null = null;
    for (const d of ds) {
      if (!cur || d.time - cur.last > 3600) groups.push((cur = { key: `drain:${wallet}:${d.slot}`, wallet, label: "drain", lt: d.slot, first: d.slot, sigs: [], last: d.time }));
      cur.sigs.push(d.sig);
      cur.last = d.time;
    }
  }
  for (const name of fs.readdirSync(DIR).filter((x) => /^normal.*\.jsonl$/.test(x)).sort()) {
    const era = name === "normal.jsonl" ? "recent" : name.slice(7, -6);
    const byW = new Map<string, NormalRow[]>();
    for (const n of readJsonl<NormalRow>(name)) under(byW, n.wallet).push(n);
    for (const [wallet, ns] of byW) {
      const slots = ns.map((n) => n.slot);
      groups.push({ key: `normal-${era}:${wallet}`, wallet, label: "normal", lt: Math.max(...slots) + 1, first: Math.min(...slots), sigs: ns.map((n) => n.sig) });
    }
  }
  return groups;
}

async function history() {
  const out = path.join(DIR, "history.jsonl");
  const done = new Set(readJsonl<HistoryRow>("history.jsonl").map((h) => h.key));
  const groups = historyGroups().filter((g) => !done.has(g.key));
  const only = nextArg("only", undefined);
  const todo = only ? groups.filter((g) => g.key.startsWith(only)) : groups;
  console.log(`${todo.length} wallets to read (${done.size} done)`);
  const w = fs.createWriteStream(out, { flags: "a" });
  let n = 0, calls = 0;
  await pool(todo, RPS, async (g) => {
    const txs: PastTx[] = [];
    let token: string | null | undefined;
    let signedBefore = 0;
    for (let page = 0; page < 3 && signedBefore < HISTORY_SIGNED; page++) {
      calls++;
      const r = await rpc<{ data?: Tx[]; paginationToken?: string | null }>("getTransactionsForAddress", [g.wallet, { transactionDetails: "full", encoding: "jsonParsed", maxSupportedTransactionVersion: 1, sortOrder: "desc", limit: 100, paginationToken: token, filters: { slot: { lt: g.lt }, status: "succeeded" } }]);
      for (const tx of r.data || []) {
        let p: Parts;
        try {
          p = partsOf(tx, g.wallet);
        } catch {
          continue; // a transaction this reader can't follow: left out of the history
        }
        txs.push({ sig: tx.transaction.signatures[0] as string, slot: tx.slot, idx: tx.transactionIndex, time: tx.blockTime, ...p });
        if (p.signed && tx.slot < g.first) signedBefore++;
      }
      token = r.paginationToken;
      if (!token || !(r.data || []).length) break;
    }
    w.write(JSON.stringify({ key: g.key, wallet: g.wallet, label: g.label, sigs: g.sigs, txs }) + "\n");
    if (++n % 100 === 0) console.log(`  ${n} of ${todo.length} wallets, ${calls} calls`);
  });
  await new Promise<void>((r) => w.end(r));
  console.log(`done: ${n} wallets, ${calls} calls`);
}

if (isCommand(import.meta.filename)) {
  fs.mkdirSync(DIR, { recursive: true });
  const commands: Record<string, () => Promise<void>> = { drains, normal, history };
  const run = commands[String(process.argv[2])];
  if (!run) {
    console.error("usage: collect.ts drains|normal|history");
    process.exit(2);
  }
  run().catch((e) => {
    console.error(hide((e instanceof Error && e.stack) || e));
    process.exit(1);
  });
}
