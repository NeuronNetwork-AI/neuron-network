#!/usr/bin/env node
// Wallet check-up's server: reads a Solana address on mainnet and says what the check-up page
// (apps/site/checkup/) shows. It only reads. The page builds the one transaction it asks a wallet to
// sign (apps/site/checkup/fix.js); this server never sees a signature or a key.
//
//   POST /checkup/scan          {"address": "<base58>"}  everything below, from the address's
//                                                       last 500 transactions and its token
//                                                       accounts as they are now
//   POST /checkup/permissions   {"address": "<base58>"}  only the token accounts' open
//                                                       permissions, read fresh (after a fix)
//   GET  /checkup/blockhash                              a recent mainnet blockhash, for the
//                                                       page's transaction
//   GET  /checkup/health                                 how many scans today, and the cap
//
// What it finds comes from apps/site/checkup/detect.js, the same code the measurements ran
// (packages/model/judge/transfers/poisoning.cjs).
//
// Privacy: the address travels in the request's body, so the request log Railway keeps (paths
// only) never holds it, and nothing here writes an address or a visitor's IP anywhere. Both
// stay in memory only as long as a cache entry or a rate-limit window lasts. The reads go to
// Helius, a Solana data provider, under our key.
//
// Cost: getTransactionsForAddress (Helius's own method) costs about 10 credits per 100
// transactions it returns, so a scan of 500 costs about 50, plus a few for the other reads.
// Scans per visitor and per day are capped (below), and a repeat within two minutes is served
// from memory.
//
// Environment:
//   HELIUS_API_KEY        the key (never printed)
//   CHECKUP_RPC           another RPC instead of Helius (tests, a local validator); without
//                         getTransactionsForAddress it reads history one transaction at a time
//   CHECKUP_DAILY_SCANS   scans a day for everyone together (default 2000)
//   PORT                  default 8080
"use strict";
const http = require("http");
const path = require("path");
const detect = require(path.join(__dirname, "..", "site", "checkup", "detect.js"));
const { isAddress } = require(path.join(__dirname, "..", "site", "checkup", "fix.js"));

const KEY = process.env.HELIUS_API_KEY || "";
const RPC = process.env.CHECKUP_RPC || (KEY ? `https://mainnet.helius-rpc.com/?api-key=${KEY}` : "");
const DAILY = Number(process.env.CHECKUP_DAILY_SCANS || 2000);
/** Transactions a scan reads, newest first. */
const HISTORY = 500;
/** Fake addresses a scan lists; a busy bot wallet can have hundreds. The count says how many. */
const MAX_FAKES = 60;
const hide = (s) => String(s).replace(/api-key=[^&\s"]+/gi, "api-key=***");

// ---- reading the chain ------------------------------------------------------------------------

class RpcError extends Error {
  constructor(method, error) {
    super(`${method}: ${hide(JSON.stringify(error))}`);
    this.code = error && error.code;
  }
}

async function rpc(method, params, { tries = 3 } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(RPC, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(25_000),
      });
      if (r.status === 429 || r.status >= 500) throw new Error(`${method}: HTTP ${r.status}`);
      const j = await r.json();
      if (j.error) throw new RpcError(method, j.error);
      return j.result;
    } catch (e) {
      // An answer that says the request itself is wrong won't change on a retry.
      if (e instanceof RpcError || attempt >= tries) throw new Error(hide(e.message || e), { cause: e });
      await new Promise((res) => setTimeout(res, 600 * attempt));
    }
  }
}

const TX_OPTS = { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" };

/** The address's last HISTORY successful transactions, newest first. Helius's
 *  getTransactionsForAddress also returns those that only touch the address's token accounts,
 *  which is where a zero-amount token poisoning lands; an RPC without it gets them one by one,
 *  for the address alone. */
async function history(address) {
  try {
    const r = await rpc("getTransactionsForAddress", [address, { transactionDetails: "full", ...TX_OPTS, sortOrder: "desc", limit: HISTORY, filters: { status: "succeeded", tokenAccounts: "all" } }]);
    return r.data || [];
  } catch (e) {
    const code = e.cause && e.cause.code;
    if (code !== -32601 && code !== -32600 && !/not found|unknown method|not supported/i.test(e.message)) throw e;
  }
  const sigs = await rpc("getSignaturesForAddress", [address, { limit: HISTORY, commitment: "confirmed" }]);
  const ok = sigs.filter((s) => !s.err).map((s) => s.signature);
  const out = [];
  for (let i = 0; i < ok.length; i += 8) out.push(...(await Promise.all(ok.slice(i, i + 8).map((s) => rpc("getTransaction", [s, TX_OPTS])))));
  return out.filter(Boolean);
}

const TOKEN_PROGRAMS = [detect.TOKEN, detect.TOKEN_2022];
async function tokenAccounts(address) {
  const lists = await Promise.all(TOKEN_PROGRAMS.map((programId) => rpc("getTokenAccountsByOwner", [address, { programId }, { encoding: "jsonParsed", commitment: "confirmed" }])));
  return lists.flatMap((l) => l.value || []);
}

/** Names for the tokens a scan mentions: { mint: { symbol, name } }. The two stablecoins and
 *  wrapped SOL are known; the rest come from Helius's token metadata, where it has them. A
 *  name is only a label: the page always shows the mint too. */
async function names(mints) {
  const out = { [detect.WSOL]: { symbol: "wSOL", name: "Wrapped SOL" } };
  for (const [mint, symbol] of Object.entries(detect.STABLE)) out[mint] = { symbol, name: symbol };
  const unknown = [...new Set(mints)].filter((m) => m && !out[m]).slice(0, 100);
  if (unknown.length && !process.env.CHECKUP_RPC) {
    try {
      const assets = await rpc("getAssetBatch", { ids: unknown }, { tries: 1 });
      for (const a of assets || []) {
        const meta = a && a.content && a.content.metadata;
        const symbol = (meta && meta.symbol) || (a && a.token_info && a.token_info.symbol);
        if (a && a.id && (symbol || (meta && meta.name))) out[a.id] = { symbol: clean(symbol), name: clean(meta && meta.name) };
      }
    } catch (_) {
      // Names are a nicety; the page shows the mint without one.
    }
  }
  return out;
}
/** A token's name as its creator wrote it: plain text, short. The page puts it in as text. */
const clean = (s) => (typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 32) : "") || null;

// ---- a scan -----------------------------------------------------------------------------------

/** Everything the page shows for `address`. Amounts are strings of whole units (with their
 *  decimals), times are Unix seconds. */
async function scan(address) {
  const [info, accounts] = await Promise.all([rpc("getAccountInfo", [address, { encoding: "jsonParsed", commitment: "confirmed" }]), tokenAccounts(address)]);
  const what = detect.accountKind(info && info.value);
  const out = { address, kind: what.kind, owner: what.owner, at: Math.floor(Date.now() / 1000) };
  if (what.kind === "token-account") return { ...out, wallet: what.wallet };
  if (!["wallet", "empty", "handed"].includes(what.kind)) return out;
  out.lamports = info && info.value ? String(info.value.lamports) : "0";

  const txs = await history(address);
  const times = txs.map((t) => t && t.blockTime).filter(Boolean);
  out.history = { read: txs.length, all: txs.length < HISTORY, from: times.length ? Math.min(...times) : null, to: times.length ? Math.max(...times) : null };

  const transfers = txs.flatMap((t) => detect.transfersOf(t, address));
  const found = detect.findPoisoning(transfers);
  const handovers = txs.flatMap((t) => detect.handoversOf(t, address));
  const perms = detect.readPermissions(accounts, address);

  const realOf = (a) => {
    const r = found.real.get(a);
    return r ? { paid: r.paid, got: r.got, last: r.last } : null;
  };
  const fakes = found.attempts
    .map((f) => ({ ...f, dust: { ...f.dust, amount: f.dust.amount.toString() }, real: realOf(f.imitates) }))
    .sort((a, b) => (a.ends === "both") - (b.ends === "both") || a.firstAt - b.firstAt)
    .reverse();
  out.fakes = fakes.slice(0, MAX_FAKES);
  out.fakeCount = fakes.length;
  out.strangers = found.strangers;
  out.realCount = found.real.size;
  out.losses = found.losses.map((l) => ({ ...l, amount: l.amount.toString(), real: realOf(l.imitates) })).sort((a, b) => b.at - a.at);

  // When each open approval was given, where the history still holds it.
  const approved = new Map();
  for (const h of handovers) if (h.type === "approve" && !approved.has(`${h.account} ${h.to}`)) approved.set(`${h.account} ${h.to}`, { at: h.time, sig: h.sig });
  out.delegates = perms.delegates.map((d) => ({ ...d, since: approved.get(`${d.account} ${d.delegate}`) || null }));
  out.closers = perms.closers;
  // A handed-over account can be the wallet's again (closed by whoever took it, then made anew
  // at the same address, as a wallet's usual token account is): `mineAgain` says so.
  const mine = new Set(accounts.map((a) => a.pubkey));
  out.handovers = handovers
    .filter((h) => h.type === "owner" || h.type === "wallet")
    .map((h) => ({ ...h, mineAgain: h.type === "owner" && mine.has(h.account) }))
    .sort((a, b) => b.time - a.time);

  out.tokens = await names([...out.delegates.map((d) => d.mint), ...out.closers.map((c) => c.mint), ...out.handovers.map((h) => h.mint), ...out.losses.map((l) => l.asset)].filter((m) => m && m !== "SOL"));
  return out;
}

// ---- limits -----------------------------------------------------------------------------------

/** Requests per visitor per ten minutes, by kind. A visitor is told apart by the address
 *  Railway's edge saw (X-Real-IP, passed on by the site's Caddy), as the terminal does. */
const PER_CLIENT = { scan: 8, permissions: 40, blockhash: 40 };
const use = { window: 0, byClient: new Map(), day: "", scans: 0 };
function allowed(client, kind) {
  const w = Math.floor(Date.now() / 600_000);
  if (w !== use.window) Object.assign(use, { window: w, byClient: new Map() });
  const key = `${kind} ${client}`;
  const n = (use.byClient.get(key) || 0) + 1;
  if (n > PER_CLIENT[kind]) return false;
  use.byClient.set(key, n);
  return true;
}
function dailyAllowed() {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== use.day) Object.assign(use, { day: today, scans: 0 });
  if (use.scans >= DAILY) return false;
  use.scans++;
  return true;
}
const clientOf = (req) => String(req.headers["x-real-ip"] || req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket.remoteAddress || "?";

// A scan of the same address within two minutes is the same answer; one in flight is shared.
const CACHE_MS = 120_000;
const cache = new Map(); // address -> { at, result: Promise }
function cachedScan(address) {
  const now = Date.now();
  for (const [k, v] of cache) if (now - v.at > CACHE_MS) cache.delete(k);
  const hit = cache.get(address);
  if (hit) return { result: hit.result, cached: true };
  const result = scan(address);
  cache.set(address, { at: now, result });
  result.catch(() => cache.delete(address));
  return { result, cached: false };
}
/** After a removal the page reads the permissions again. If they no longer match the scan in
 *  memory, that scan is forgotten, so checking the address again doesn't show what was removed. */
async function forgetIfChanged(address, perms) {
  const hit = cache.get(address);
  if (!hit) return;
  const key = (p) => JSON.stringify([...p.delegates.map((d) => `d ${d.account} ${d.delegate} ${d.allowed}`), ...p.closers.map((c) => `c ${c.account} ${c.closer}`)].sort());
  const old = await hit.result.catch(() => null);
  if (old && old.delegates && key(old) !== key(perms) && cache.get(address) === hit) cache.delete(address);
}

let blockhash = { at: 0, value: null };
async function recentBlockhash() {
  if (blockhash.value && Date.now() - blockhash.at < 10_000) return blockhash.value;
  const r = await rpc("getLatestBlockhash", [{ commitment: "confirmed" }]);
  blockhash = { at: Date.now(), value: { blockhash: r.value.blockhash, lastValidBlockHeight: r.value.lastValidBlockHeight } };
  return blockhash.value;
}

// ---- the server -------------------------------------------------------------------------------

const counts = { scans: 0, cached: 0, failed: 0, refused: 0 };
function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function addressFrom(req) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > 1024) return { error: "too large" };
    chunks.push(c);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (_) {
    return { error: "not JSON" };
  }
  const address = body && typeof body.address === "string" ? body.address.trim() : "";
  return isAddress(address) ? { address } : { error: "That isn't a Solana address." };
}

async function handle(req, res) {
  const url = new URL(req.url, "http://x");
  const route = `${req.method} ${url.pathname.replace(/\/$/, "")}`;
  if (route === "GET /checkup/health") return send(res, 200, { ok: Boolean(RPC), scansToday: use.day === new Date().toISOString().slice(0, 10) ? use.scans : 0, cap: DAILY });
  const kind = { "POST /checkup/scan": "scan", "POST /checkup/permissions": "permissions", "GET /checkup/blockhash": "blockhash" }[route];
  if (!kind) return send(res, 404, { error: "not found" });
  if (!RPC) return send(res, 503, { error: "The check-up isn't set up on this server." });
  if (!allowed(clientOf(req), kind)) {
    counts.refused++;
    return send(res, 429, { error: "Too many checks from here. Try again in a few minutes." });
  }
  try {
    if (kind === "blockhash") return send(res, 200, await recentBlockhash());
    const { address, error } = await addressFrom(req);
    if (error) return send(res, 400, { error });
    if (kind === "permissions") {
      const accounts = await tokenAccounts(address);
      const perms = detect.readPermissions(accounts, address);
      await forgetIfChanged(address, perms);
      return send(res, 200, { address, ...perms, at: Math.floor(Date.now() / 1000) });
    }
    if (!cache.has(address) && !dailyAllowed()) {
      counts.refused++;
      return send(res, 503, { error: "The check-up has done as many checks as it can today. Try again tomorrow." });
    }
    const { result, cached } = cachedScan(address);
    const out = await result;
    if (cached) counts.cached++;
    else counts.scans++;
    return send(res, 200, out);
  } catch (e) {
    counts.failed++;
    console.error(`checkup: ${kind} failed: ${hide(e.message || e)}`);
    return send(res, 502, { error: "Solana didn't answer in time. Try again in a moment." });
  }
}

function start(port = Number(process.env.PORT || 8080)) {
  const server = http.createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) send(res, 500, { error: "Something went wrong." });
    });
  });
  server.listen(port, () => console.log(`checkup: listening on ${port}, ${RPC ? (process.env.CHECKUP_RPC ? "custom RPC" : "Helius") : "no RPC set"}, ${DAILY} scans a day`));
  // Once an hour, how many: never which addresses or who asked.
  const tick = setInterval(() => {
    if (counts.scans || counts.cached || counts.failed || counts.refused) console.log(`checkup: last hour ${counts.scans} scans, ${counts.cached} from memory, ${counts.failed} failed, ${counts.refused} refused`);
    Object.assign(counts, { scans: 0, cached: 0, failed: 0, refused: 0 });
  }, 3_600_000);
  tick.unref();
  return server;
}

module.exports = { scan, history, tokenAccounts, start, handle, HISTORY };
if (require.main === module) start();
