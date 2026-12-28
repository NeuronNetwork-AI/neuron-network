// How common address poisoning is among ordinary Solana wallets: step 1 of the wallet
// check-up (apps/site/checkup). For each ordinary wallet the transfer judge sampled (normal*.jsonl,
// see collect.ts), it reads the wallet's last 500 transactions before it was sampled, the
// ones that only touch its token accounts included, keeps the transfers to or from the wallet,
// and runs the check-up's detector (apps/site/checkup/detect.js) on them. It only reads: nothing is
// sent or signed.
//
//   node packages/model/judge/transfers/poisoning.ts read      # fetch (resumes), into data/poisoning-transfers.jsonl
//   node packages/model/judge/transfers/poisoning.ts report    # detect and report, into data/poisoning.json
//   node packages/model/judge/transfers/poisoning.ts show <n>  # n flagged cases to check by hand
//
// Needs HELIUS_API_KEY (getTransactionsForAddress is Helius's). The key never appears in
// output. About 10 credits per 100 transactions read: some 53,000 for the 1,055 wallets.

import fs from "node:fs";
import path from "node:path";
import { historyGroups, DIR } from "./collect.ts";
import { found, messageOf } from "../../scripts/options.ts";
import detect from "../../../../apps/site/checkup/detect.js";
import type { Attempt, Loss, Transaction, Transfer } from "../../../../apps/site/checkup/detect.js";

const { transfersOf, findPoisoning, isDust } = detect;

type Stored = Omit<Transfer, "amount"> & { amount: string };
type WalletRow = { key: string; wallet: string; txs: number; unread: number; from: number; to: number; transfers: Stored[] };
type Wallet = { key: string; era: string; wallet: string; txs: number; days: number; real: number; realSet: string[]; dustFrom: string[]; dustIn: number; attempts: Attempt[]; losses: Loss[]; strangers: number };
type Case = { kind: "LOSS" | "attempt"; w: Wallet } & Pick<Loss, "fake" | "imitates" | "ends" | "sig"> & Partial<Loss & Attempt>;

const KEY = process.env.HELIUS_API_KEY || "";
const URL_ = `https://mainnet.helius-rpc.com/?api-key=${KEY}`;
const RPS = Number(process.env.RPS || 4);
const PER_WALLET = 500;
const OUT = process.env.POISON_IN || path.join(DIR, "poisoning-transfers.jsonl");
const REPORT = process.env.POISON_REPORT || path.join(DIR, "poisoning.json");
const hide = (s: unknown) => String(s).replace(/api-key=[^&\s"]+/g, "api-key=***");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
      await sleep(1500 * tries);
    }
  }
}

async function pool<Item>(items: Item[], n: number, fn: (item: Item) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) await fn(items[i++] as Item);
  }));
}

const readJsonl = (p: string): WalletRow[] => (fs.existsSync(p) ? fs.readFileSync(p, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const enc = (t: Transfer): Stored => ({ ...t, amount: t.amount.toString() });
const dec = (t: Stored): Transfer => ({ ...t, amount: BigInt(t.amount) });

async function read() {
  if (!KEY) throw new Error("HELIUS_API_KEY isn't set");
  const done = new Set(readJsonl(OUT).map((w) => w.key));
  const groups = historyGroups().filter((g) => g.label === "normal" && !done.has(g.key)).slice(0, Number(process.env.LIMIT || Infinity));
  console.log(`${groups.length} wallets to read (${done.size} done)`);
  const w = fs.createWriteStream(OUT, { flags: "a" });
  let n = 0, txs = 0, failed = 0;
  await pool(groups, 3, async (g) => {
    let r: { data?: Transaction[] };
    try {
      r = await rpc("getTransactionsForAddress", [g.wallet, { transactionDetails: "full", encoding: "jsonParsed", maxSupportedTransactionVersion: 1, sortOrder: "desc", limit: PER_WALLET, filters: { slot: { lt: g.lt }, status: "succeeded", tokenAccounts: "all" } }]);
    } catch (e) {
      failed++;
      console.error(`  ${g.wallet.slice(0, 6)}: ${hide((e as Error).message)}`);
      return;
    }
    const list = r.data || [];
    const transfers: Stored[] = [];
    let unread = 0;
    for (const tx of list) {
      try {
        transfers.push(...transfersOf(tx, g.wallet).map(enc));
      } catch {
        unread++;
      }
    }
    const times = list.map((t) => t.blockTime).filter((t) => t != null);
    w.write(JSON.stringify({ key: g.key, wallet: g.wallet, txs: list.length, unread, from: Math.min(...times), to: Math.max(...times), transfers }) + "\n");
    txs += list.length;
    if (++n % 50 === 0) console.log(`  ${n} of ${groups.length} wallets, ${txs} transactions`);
  });
  await new Promise<void>((r) => w.end(r));
  console.log(`done: ${n} wallets, ${txs} transactions, ${failed} failed`);
}

function analyse(): Wallet[] {
  const rows = readJsonl(OUT);
  return rows.map((w) => {
    const ts = w.transfers.map(dec);
    const p = findPoisoning(ts);
    const dustFrom = [...new Set(ts.filter((t) => t.dir === "in" && !t.signed && isDust(t)).map((t) => t.other))].filter((x) => !p.real.has(x));
    return { key: w.key, era: w.key.startsWith("normal-2024") ? "2024" : "recent", wallet: w.wallet, txs: w.txs, days: (w.to - w.from) / 86400, real: p.real.size, realSet: [...p.real.keys()], dustFrom, dustIn: ts.filter((t) => t.dir === "in" && !t.signed && isDust(t)).length, attempts: p.attempts, losses: p.losses, strangers: p.strangers };
  });
}

/** Chance: each wallet's dust senders against the NEXT wallet's real addresses, where a match
 *  can only be chance. Returns the matches at one end and at both ends, over all wallets. */
function chance(g: Wallet[]): { one: number; both: number } {
  let one = 0, both = 0;
  for (const [i, w] of g.entries()) {
    const other = found(g[(i + 1) % g.length]);
    const starts = new Set(other.realSet.map((a) => a.slice(0, 4)));
    const ends = new Set(other.realSet.map((a) => a.slice(-4)));
    const real = new Set(other.realSet);
    for (const x of w.dustFrom) {
      if (real.has(x)) continue;
      const s = starts.has(x.slice(0, 4)), e = ends.has(x.slice(-4));
      if (s && e) both++;
      else if (s || e) one++;
    }
  }
  return { one, both };
}

const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : "-");
const median = (xs: number[]): number | null => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? null;

const secondsAfter = (attempts: Attempt[]) => attempts.flatMap((a) => a.after ?? []);

function report() {
  const ws = analyse();
  const out: Record<string, object> = {};
  for (const era of ["recent", "2024", "all"]) {
    const g = ws.filter((w) => era === "all" || w.era === era);
    const strong = g.filter((w) => w.attempts.some((a) => a.ends === "both"));
    const any = g.filter((w) => w.attempts.length);
    const att = g.flatMap((w) => w.attempts);
    const lost = g.filter((w) => w.losses.some((l) => l.dustFirst));
    const afters = secondsAfter(att);
    const o = {
      wallets: g.length,
      medianTxs: median(g.map((w) => w.txs)),
      medianDays: median(g.map((w) => w.days)),
      withDust: g.filter((w) => w.dustIn).length,
      withAttempt: any.length,
      withBothEnds: strong.length,
      attempts: att.length,
      attemptsBothEnds: att.filter((a) => a.ends === "both").length,
      attemptsOneEnd: att.filter((a) => a.ends !== "both").length,
      byAsset: att.reduce<Record<string, number>>((m, a) => (a.assets.forEach((x) => (m[x] = (m[x] || 0) + 1)), m), {}),
      medianSecondsAfterRealTransfer: median(afters),
      within10Minutes: afters.filter((s) => s <= 600).length,
      paidAFake: lost.length,
      lossesAfterDust: g.flatMap((w) => w.losses.filter((l) => l.dustFirst)).length,
      lookalikePaymentsNoDust: g.flatMap((w) => w.losses.filter((l) => !l.dustFirst)).length,
      chance: chance(g),
      afterOneEnd: { median: median(secondsAfter(att.filter((a) => a.ends !== "both"))), within10Minutes: att.filter((a) => a.ends !== "both" && a.after != null && a.after <= 600).length },
      afterBothEnds: { median: median(secondsAfter(att.filter((a) => a.ends === "both"))), within10Minutes: att.filter((a) => a.ends === "both" && a.after != null && a.after <= 600).length },
    };
    out[era] = o;
    console.log(`\n${era}: ${o.wallets} wallets (median ${o.medianTxs} transactions over ${o.medianDays?.toFixed(1)} days)`);
    console.log(`  got dust from someone           ${o.withDust} (${pct(o.withDust, o.wallets)})`);
    console.log(`  got dust from a lookalike       ${o.withAttempt} (${pct(o.withAttempt, o.wallets)}), both ends ${o.withBothEnds} (${pct(o.withBothEnds, o.wallets)})`);
    console.log(`  lookalike addresses             ${o.attempts} (both ends ${o.attemptsBothEnds}, one end ${o.attemptsOneEnd}); by asset ${JSON.stringify(o.byAsset)}`);
    console.log(`  dust after the real transfer    median ${o.medianSecondsAfterRealTransfer} s, ${o.within10Minutes} within 10 minutes`);
    console.log(`  paid a lookalike that sent dust ${o.paidAFake} wallets, ${o.lossesAfterDust} payments; lookalike payments without dust first ${o.lookalikePaymentsNoDust}`);
    console.log(`  one end:   median ${o.afterOneEnd.median} s after, ${o.afterOneEnd.within10Minutes} within 10 min; both ends: median ${o.afterBothEnds.median} s, ${o.afterBothEnds.within10Minutes} within 10 min`);
    console.log(`  chance (dust senders vs another wallet's real addresses): one end ${o.chance.one}, both ends ${o.chance.both}`);
  }
  fs.writeFileSync(REPORT, JSON.stringify(out, null, 2) + "\n");
}

function show() {
  const n = Number(process.argv[3] || 20);
  const ws = analyse();
  const cases = ws.flatMap((w): Case[] => [...w.losses.map((l) => ({ kind: "LOSS" as const, w, ...l })), ...w.attempts.map((a) => ({ kind: "attempt" as const, w, ...a }))]);
  const amt = (c: Case) => (c.amount == null ? "" : ` ${Number(c.amount) / 10 ** (c.decimals || 0)} ${c.asset === "SOL" ? "SOL" : c.asset?.slice(0, 6)}`);
  for (const c of cases.slice(0, n)) {
    console.log(`${c.kind} ${c.ends.padEnd(5)} wallet ${c.w.wallet}\n   real ${c.imitates}\n   fake ${c.fake}${amt(c)}  after ${c.after ?? "-"} s  dust ${c.times ?? (c.dustFirst ? "before" : "none")}  ${c.assets ? c.assets.join(",") : ""}\n   https://explorer.solana.com/tx/${c.sig}`);
  }
}

const commands: Record<string, () => void | Promise<void>> = { read, report, show };
const run = commands[String(process.argv[2])];
if (!run) {
  console.error("usage: poisoning.ts read|report|show [n]");
  process.exit(1);
}
Promise.resolve(run()).catch((e) => {
  console.error(hide(messageOf(e)));
  process.exit(1);
});
