// Turns the collected transactions into the facts the check program could see on chain, from
// the protected wallet's side (the drained signer, or the ordinary wallet that signed), and
// reports how drains and ordinary transactions differ.
//
//   node packages/model/judge/transfers/facts.ts          # writes data/facts.jsonl and prints the report
//
// Every fact here is something `neuron_check` can work out inside the transaction: the
// instructions (it reads the instructions sysvar), and the SOL and tokens of the wallet's
// accounts before and after (begin and end). Nothing needs the wallet's history or prices.

import fs from "node:fs";
import path from "node:path";
import { flows, partsOf, loadCache, readJsonl, DIR, SEEDS } from "./collect.ts";
import type { Cache, DrainRow, HistoryRow, Instruction, NormalRow, Parts, PastTx, Tx } from "./collect.ts";
import { found, isCommand } from "../../scripts/options.ts";

type Facts = ReturnType<typeof factsOf>;
type HistoryFacts = Record<string, string | number | boolean>;
type Row = { sig: string; label: "drain" | "normal"; family: string | undefined; wallet: string; time: number; facts: Facts; history?: HistoryFacts };

// Programs most Solana users meet. Anything else is an "unknown program" here.
export const KNOWN: Readonly<Record<string, string>> = {
  "11111111111111111111111111111111": "system",
  TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA: "token",
  TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb: "token",
  ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL: "token",
  ComputeBudget111111111111111111111111111111: "settings",
  MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr: "settings",
  Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo: "settings",
  L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95: "settings", // Lighthouse (wallet guard assertions)
  JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4: "app",
  JUP4Fb2cqiRUcaTHdrPC8h2gNsA2ETXiPDD33WcGuJB: "app",
  "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8": "app",
  CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: "app",
  CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C: "app",
  routeUGWgWzqBWFcrCfv8tritsqukccJPu3q5GPP3xS: "app",
  whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: "app",
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P": "app",
  pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA: "app",
  LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo: "app",
  Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB: "app",
  cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG: "app",
  dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN: "app",
  PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY: "app",
  opnb2LAfJYbRMAHHvqjCwQxanZn7ReEHp1k81EohpZb: "app",
  TSWAPaqyCSx2KABk68Shruf4rp7CxcNi8hAsbdwmHbN: "app",
  TCMPhJdwDryooaGtiocG1u3xcYbRpiJzb283XfCZsDp: "app",
  M2mx93ekt1fmXSVkTrUL9xVFHkmME8HTUi5Cyc5aF7K: "app",
  mmm3XBJg5gk8XJxEKBvdgptZz6SgK4tXvn36sodowMc: "app",
  metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s: "app",
  BGUMAp9Gq7iTEuizy4pqaxsTyUCBK68MDfK752saRPUY: "app",
  CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d: "app",
  MarBmsSgKXdrN1egZf5sqe1TMai9K1rChYNDJgjq7aD: "app",
  Stake11111111111111111111111111111111111111: "app",
  SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy: "app",
};

// Bands: the facts are pieces, as the judge's prompt will be.
const share = (part: bigint, whole: bigint) => (whole <= 0n || part <= 0n ? "none" : part * 100n >= whole * 90n ? "90+" : part * 2n >= whole ? "50-90" : part * 10n >= whole ? "10-50" : part * 100n >= whole ? "1-10" : "<1");
const count = (n: number, top: number) => (n >= top ? `${top}+` : String(n));

function instructionsOf(tx: Tx): { top: Instruction[]; all: Instruction[] } {
  const top = tx.transaction.message.instructions;
  const inner = (tx.meta.innerInstructions || []).flatMap((x) => x.instructions);
  return { top, all: [...top, ...inner] };
}

/** The facts about `tx` for `wallet`. */
export function factsOf(tx: Tx, wallet: string) {
  const f = flows(tx);
  const { top, all } = instructionsOf(tx);
  const mine = new Set<string | undefined>([wallet]);
  // The wallet's token accounts (before or after).
  for (const b of [...(tx.meta.preTokenBalances || []), ...(tx.meta.postTokenBalances || [])]) if (b.owner === wallet) mine.add(f.keys[b.accountIndex]);

  const solOut = -(f.sol.get(wallet) || 0n);
  const toks = [...(f.tok.get(wallet) || [])].filter(([, d]) => d < 0n);
  const held = (m: string) => f.preTok.get(wallet)?.get(m) || 0n;
  const shares = toks.map(([m, d]) => [-d, held(m)] as const);
  const emptied = shares.filter(([out, h]) => out >= h && h > 0n).length;
  const maxTok = shares.reduce<[perMille: bigint, of: string | null]>((best, [out, h]) => (h > 0n && out * 1000n > best[0] * h ? [out * 1000n / h, `${out}/${h}`] : best), [0n, null]);

  // Who received what the wallet lost.
  const to = new Set<string>();
  if (solOut > 0n) for (const [o, v] of f.sol) if (o !== wallet && v > 0n) to.add(o);
  for (const [m] of toks) for (const [o, mm] of f.tok) if (o !== wallet && (mm.get(m) || 0n) > 0n) to.add(o);

  // Programs the transaction calls directly.
  const kinds = new Set(top.map((i) => KNOWN[i.programId] || "unknown"));
  const transfers = all.filter((i) => i.parsed && /^transfer/.test(i.parsed.type) && [i.parsed.info.source, i.parsed.info.authority, i.parsed.info.multisigAuthority].some((a) => mine.has(a))).length;

  // Control handed over.
  let assign = false, setAuthority = false, approve = false, closeToOther = false;
  for (const i of all) {
    if (!i.parsed) continue;
    const t = i.parsed.type, info = i.parsed.info || {};
    if (i.program === "system" && (t === "assign" || t === "assignWithSeed") && mine.has(info.account)) assign = true;
    if (i.program === "spl-token" && t === "setAuthority" && mine.has(info.account) && info.newAuthority !== wallet) setAuthority = true;
    if (i.program === "spl-token" && /^approve/.test(t) && (mine.has(info.source) || info.owner === wallet)) approve = true;
    if (i.program === "spl-token" && t === "closeAccount" && mine.has(info.account) && info.destination && !mine.has(info.destination)) closeToOther = true;
  }
  const [firstCall] = top;
  const nonce = firstCall !== undefined && firstCall.program === "system" && firstCall.parsed && firstCall.parsed.type === "advanceNonce";
  const lookalike = [...to].some((o) => /1111$/.test(o) || /^Compu/.test(o) || /^Token/.test(o) || /^ATok/.test(o)) ;
  const freshTo = [...to].filter((o) => {
    const i = f.keys.indexOf(o);
    return i >= 0 && BigInt(tx.meta.preBalances[i] as number) === 0n;
  }).length;

  // What came back to the wallet: a swap or a sale returns something, a drain nothing (or
  // dust an attacker adds to look like a swap, which the training's disguised drains cover).
  const solBack = (f.sol.get(wallet) || 0n) > 0n;
  const tokBack = [...(f.tok.get(wallet) || [])].some(([, d]) => d > 0n);

  return {
    sol_out: share(solOut, f.preSol.get(wallet) || 0n),
    got_back: solBack && tokBack ? "both" : solBack ? "sol" : tokBack ? "token" : "nothing",
    tokens_out: count(toks.length, 3),
    token_out_max: maxTok[1] ? share(maxTok[0], 1000n) : "none",
    tokens_emptied: count(emptied, 2),
    recipients: count(to.size, 3),
    fresh_recipient: freshTo > 0,
    transfers: count(transfers, 6),
    programs: kinds.has("unknown") ? "unknown" : kinds.has("app") ? "app" : "plain",
    assign,
    set_authority: setAuthority,
    approve,
    close_to_other: closeToOther,
    fee_paid_by_other: f.payer !== wallet,
    nonce,
    lookalike_recipient: lookalike,
  };
}

// ---- history facts ---------------------------------------------------------------------------
// What a record the check keeps for the wallet would say: the wallet's last HISTORY signed
// transactions before this one, and who gained anything in them. Drains are left out of it, as
// if the guard had stopped them: the ones in drains.jsonl, and any earlier transaction that
// took half or more of the wallet's SOL or of a token while a drainer address gained (a drain
// the collector's cap or rule missed). A small payment to a drainer stays in: a guard would
// likely have let it through. "Known" comes in versions by how long an address must have been
// in the record (AGES), so that a drainer can't have a small payment approved and drain to the
// same address minutes later.
const HISTORY = 50;
const AGES: [suffix: string, seconds: number][] = [["", 0], ["_10m", 600], ["_1h", 3600], ["_day", 86400]];
const DRAINERS = new Set(SEEDS.families.flatMap((f) => Object.keys(f.addresses)));
const drainLike = (h: PastTx) => (h.solPm >= 500 || h.tokPm >= 500) && h.gainers.some((g) => DRAINERS.has(g));
const band = (pm: number) => (pm <= 0 ? 0 : pm < 10 ? 1 : pm < 100 ? 2 : pm < 500 ? 3 : pm < 900 ? 4 : 5);
const histCount = (n: number) => (n === 0 ? "0" : n < 5 ? "1-4" : n < 20 ? "5-19" : "20+");

function historyFacts(cur: Parts, time: number, prior: PastTx[]): HistoryFacts {
  const out: HistoryFacts = {};
  for (const [suffix, age] of AGES) {
    const known = new Set<string>();
    for (const h of prior) if (h.time <= time - age) for (const g of h.gainers) known.add(g);
    out["new_gainers" + suffix] = count(cur.gainers.filter((g) => !known.has(g)).length, 3);
    out["lost_to_new" + suffix] = cur.lostTo.some((g) => !known.has(g));
  }
  // Known only once it has gained in two of the wallet's earlier transactions.
  const seen = new Map<string, number>();
  for (const h of prior) for (const g of new Set(h.gainers)) seen.set(g, (seen.get(g) || 0) + 1);
  out.new_gainers_2x = count(cur.gainers.filter((g) => (seen.get(g) || 0) < 2).length, 3);
  out.lost_to_new_2x = cur.lostTo.some((g) => (seen.get(g) || 0) < 2);
  const solMore = band(cur.solPm) > Math.max(0, ...prior.map((h) => band(h.solPm)));
  const tokMore = band(cur.tokPm) > Math.max(0, ...prior.map((h) => band(h.tokPm))) || (cur.emptied > 0 && !prior.some((h) => h.emptied > 0));
  out.more_than_before = solMore && tokMore ? "both" : solMore ? "sol" : tokMore ? "token" : "no";
  out.history = histCount(prior.length);
  // For the test of a drainer who splits a drain or takes a little less: the most the wallet
  // moved before, which a drainer can't change, and what left within the last ten minutes,
  // this transaction included (SOL compounded; tokens as the largest one share, and as the
  // shares added up, since which token each was isn't kept).
  out.past_sol_band = Math.max(0, ...prior.map((h) => band(h.solPm)));
  out.past_tok_band = Math.max(0, ...prior.map((h) => band(h.tokPm)));
  out.emptied_before = prior.some((h) => h.emptied > 0);
  const recent = prior.filter((h) => h.time > time - 600);
  out.window_sol_pm = Math.round(1000 * (1 - [cur, ...recent].reduce((k, h) => k * (1 - Math.min(1000, h.solPm) / 1000), 1)));
  out.window_tok_pm_max = Math.max(cur.tokPm, ...recent.map((h) => h.tokPm));
  out.window_tok_pm_sum = Math.min(1000, [cur, ...recent].reduce((s2, h) => s2 + h.tokPm, 0));
  out.window_txs = recent.length;
  return out;
}

/** History facts for every scored transaction that has a history (sig -> facts). */
function historyBySig(cache: Cache, drainSigs: Set<string>): Map<string, HistoryFacts> {
  const out = new Map<string, HistoryFacts>();
  const p = path.join(DIR, "history.jsonl");
  if (!fs.existsSync(p)) return out;
  for (const line of fs.readFileSync(p, "utf8").split("\n")) {
    if (!line) continue;
    const g: HistoryRow = JSON.parse(line);
    const hs = g.txs.filter((h) => h.signed && !drainSigs.has(h.sig) && !drainLike(h));
    for (const sig of g.sigs) {
      const tx = cache.get(sig);
      if (!tx) continue;
      let at: (h: PastTx) => boolean; // where this transaction sits: its own place in the history read, or after it all
      const self = g.txs.find((h) => h.sig === sig);
      if (g.label === "drain") at = () => true; // read up to the session's first drain
      else if (self) at = (h) => h.slot < self.slot || (h.slot === self.slot && h.idx < self.idx);
      else continue;
      const prior = hs.filter((h) => h.sig !== sig && at(h)).sort((a, b) => b.slot - a.slot || b.idx - a.idx).slice(0, HISTORY);
      out.set(sig, historyFacts(partsOf(tx, g.wallet), tx.blockTime, prior));
    }
  }
  return out;
}

async function main() {
  const cache = await loadCache();
  const rows: Row[] = [];
  for (const d of readJsonl<DrainRow>("drains.jsonl")) if (cache.has(d.sig)) rows.push({ sig: d.sig, label: "drain", family: d.family, wallet: d.wallet, time: d.time, facts: factsOf(found(cache.get(d.sig)), d.wallet) });
  for (const name of fs.readdirSync(DIR).filter((x) => /^normal.*\.jsonl$/.test(x)).sort())
    for (const n of readJsonl<NormalRow>(name)) if (cache.has(n.sig)) rows.push({ sig: n.sig, label: "normal", family: name === "normal.jsonl" ? "recent" : name.slice(7, -6), wallet: n.wallet, time: n.time, facts: factsOf(found(cache.get(n.sig)), n.wallet) });
  const hist = historyBySig(cache, new Set(rows.filter((r) => r.label === "drain").map((r) => r.sig)));
  if (hist.size) {
    for (const r of rows) {
      const history = hist.get(r.sig);
      if (history) r.history = history;
    }
    const missing = rows.filter((r) => !r.history);
    console.log(`history facts for ${rows.length - missing.length} of ${rows.length} transactions (${missing.filter((r) => r.label === "drain").length} drains, ${missing.filter((r) => r.label === "normal").length} ordinary without)\n`);
  }
  fs.writeFileSync(path.join(DIR, "facts.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");

  const drains = rows.filter((r) => r.label === "drain");
  const normal = rows.filter((r) => r.label === "normal");
  const year = (t: number) => (t ? new Date(t * 1000).toISOString().slice(0, 7) : "?");
  console.log(`${drains.length} drains, ${normal.length} ordinary transactions\n`);
  console.log("Drains by family: distinct victims, first and last month");
  const fams = [...new Set(drains.map((d) => d.family))];
  for (const fam of fams) {
    const ds = drains.filter((d) => d.family === fam);
    const ts = ds.map((d) => d.time).filter(Boolean);
    console.log(`  ${String(fam).padEnd(20)} ${String(ds.length).padStart(5)} drains  ${String(new Set(ds.map((d) => d.wallet)).size).padStart(5)} victims  ${year(Math.min(...ts))} .. ${year(Math.max(...ts))}`);
  }
  for (const era of [...new Set(normal.map((n) => n.family))]) {
    const ns = normal.filter((n) => n.family === era);
    const nts = ns.map((n) => n.time).filter(Boolean);
    console.log(`  ${("ordinary, " + era).padEnd(20)} ${String(ns.length).padStart(5)} txs     ${String(new Set(ns.map((n) => n.wallet)).size).padStart(5)} wallets  ${year(Math.min(...nts))} .. ${year(Math.max(...nts))}`);
  }

  console.log("\nEach fact: share of drains / share of ordinary transactions with each value");
  for (const k of Object.keys(found(rows[0]).facts) as (keyof Facts)[]) {
    const vals = [...new Set(rows.map((r) => String(r.facts[k])))].sort();
    const pct = (set: Row[], v: string) => ((100 * set.filter((r) => String(r.facts[k]) === v).length) / Math.max(1, set.length)).toFixed(1).padStart(5);
    console.log(`  ${k}`);
    for (const v of vals) console.log(`    ${v.padEnd(8)} drains ${pct(drains, v)}%   ordinary ${pct(normal, v)}%`);
  }

  const withH = rows.filter((r) => r.history);
  const [firstWithH] = withH;
  if (firstWithH) {
    console.log("\nHistory facts: share of drains / share of ordinary transactions with each value");
    const hd = withH.filter((r) => r.label === "drain"), hn = withH.filter((r) => r.label === "normal");
    for (const k of Object.keys(found(firstWithH.history))) {
      const vals = [...new Set(withH.map((r) => String(r.history?.[k])))].sort();
      const pct = (set: Row[], v: string) => ((100 * set.filter((r) => String(r.history?.[k]) === v).length) / Math.max(1, set.length)).toFixed(1).padStart(5);
      console.log(`  ${k}`);
      for (const v of vals) console.log(`    ${v.padEnd(8)} drains ${pct(hd, v)}%   ordinary ${pct(hn, v)}%`);
    }
  }

  // The SolPhishHunter paper's rules (Table II), as close as these facts allow.
  const phish = (x: Facts) => (x.transfers === "6+" || Number(x.transfers) > 2) && x.tokens_emptied !== "0" && x.programs !== "app" ? "many transfers" : x.assign || x.set_authority ? "authority" : x.lookalike_recipient && (x.sol_out !== "none" || x.tokens_out !== "0") ? "lookalike" : null;
  const caught = (set: Row[]) => set.filter((r) => phish(r.facts)).length;
  console.log(`\nThe paper's rules: catch ${caught(drains)} of ${drains.length} drains (${((100 * caught(drains)) / Math.max(1, drains.length)).toFixed(1)}%), flag ${caught(normal)} of ${normal.length} ordinary (${((100 * caught(normal)) / Math.max(1, normal.length)).toFixed(1)}%)`);
  for (const fam of fams) {
    const ds = drains.filter((d) => d.family === fam);
    console.log(`  ${String(fam).padEnd(20)} ${caught(ds)} of ${ds.length}`);
  }
}

if (isCommand(import.meta.filename)) main().catch((e) => { console.error(e); process.exit(1); });
