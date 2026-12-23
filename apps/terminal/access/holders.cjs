// Who holds NEURON, for the model on the Terminal page that is kept for holders (opening.cjs;
// apps/site/terminal/).
//
// A reader connects a Solana wallet and signs a message, which costs nothing and moves no
// funds. The signature shows the wallet is theirs. The terminal then asks Solana how much
// NEURON the wallet holds, and a wallet that holds any gets a pass: a random token the page
// sends with each message to the holders' model. A pass lasts a day. While it is in use the
// balance is looked up again every ten minutes, so the same tokens handed from wallet to
// wallet open the model for one wallet at a time, give or take those minutes.
//
// The check is made here, on the terminal's server. NEURON is on Solana and Neuron Network
// can't see balances there, so nothing on the chain enforces it, and a conversation with the
// holders' model is as public as any other.
//
// What counts is the amount in the wallet's own token accounts for this mint, by its whole
// address. Tokens locked in a contract or sitting in a pool aren't in the wallet, so they
// don't count.
//
// Any amount counts, unless there is a minimum in US dollars (minUsd), which can start at a set
// time (minFrom): from then on a wallet's NEURON, at the price `price()` gives (Jupiter's, in
// opening.cjs), has to be worth at least that much. A pass in use meets the minimum from its
// next message on.
//
// A wallet that meets the minimum keeps meeting it while it keeps its tokens: when it first
// qualifies, the number of tokens that was worth the minimum then is locked for it, and from
// then on it passes while it holds at least that many, whatever the price does. Qualifying goes
// by the mean price of the last day, so a short spike in the price can't buy a cheap lock. A
// wallet that holds less than its lock (it sold) loses the lock and is judged by the dollar
// rule again, which may give it a new lock at that day's price.
"use strict";

const crypto = require("crypto");
const fs = require("fs");

const passKey = (pass) => crypto.createHash("sha256").update(pass).digest("base64url");
const { walletBytes, verifySignature } = require("../signatures/index.cjs");

/** NEURON's mint on Solana's main network. */
const NEURON_MINT = "9qaj3NxuBaxCAvFg6PeJyhVwBdyn35fTx6z4bmSApump";

const HEADER = "Neuron Network: sign in as a NEURON holder";
const FOOTER = "Signing this costs nothing and moves no funds. It shows that this wallet is yours.";

const LIMITS = {
  freshMs: 5 * 60_000, // how old a signed message may be
  aheadMs: 60_000, // and how far ahead of our clock
  passMs: 24 * 3600_000, // how long a pass lasts
  recheckMs: 10 * 60_000, // how old a balance may be when a pass is used
  retryMs: 20_000, // and when a wallet signs in (someone who has just bought)
  graceMs: 60 * 60_000, // how long a holder's last balance, or the last price, stands while it can't be asked
  priceMs: 60_000, // how old the price may be
  clientPer10Min: 10, // sign-ins from one address on the network
  lookupsPerMin: 120, // balance lookups in a minute, everyone's together
  perWallet: 5, // passes one wallet has at once (its devices)
  passesMax: 20_000, // passes kept, everyone's
  meanMs: 24 * 3600_000, // the prices a wallet qualifies on: their mean over this long
  locksMax: 100_000, // wallets with a lock kept, everyone's
};

/** Something wrong with a sign-in or a pass, worded for the person. `code` is for the page. */
class HolderError extends Error {
  constructor(code, status, message, retryIn) {
    super(message);
    this.code = code;
    this.status = status;
    if (retryIn) this.retryIn = retryIn;
  }
}

// ---- the message a wallet signs --------------------------------------------------------------
// Plain text, so the wallet shows the reader exactly what they're signing. `chain` is the
// chain's genesis blockhash: a sign-in for this chain can't be replayed on another.

function buildSignIn({ wallet, chain, time }) {
  return `${HEADER}\n\nWallet: ${wallet}\nChain: ${chain}\nTime: ${time}\n\n${FOOTER}`;
}

const SIGN_IN = new RegExp(`^${HEADER}\\n\\nWallet: ([1-9A-HJ-NP-Za-km-z]{32,44})\\nChain: ([1-9A-HJ-NP-Za-km-z]{32,44})\\nTime: (\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z)\\n\\n${FOOTER}$`);

/** The fields of a message made by `buildSignIn`, or null if it isn't exactly one. */
function parseSignIn(message) {
  const m = typeof message === "string" && message.length < 600 ? SIGN_IN.exec(message) : null;
  return m ? { wallet: m[1], chain: m[2], time: m[3] } : null;
}

// ---- the balance on Solana -------------------------------------------------------------------

/**
 * How much of `mint` the wallet holds, in the token's smallest unit, added up over its token
 * accounts for that mint. Asked of the Solana RPC at `rpcUrl`. Throws when it can't be asked
 * or the answer isn't one.
 */
async function tokenBalance(rpcUrl, wallet, mint, options = {}) {
  return (await tokenBalanceAt(rpcUrl, wallet, mint, options)).amount;
}

/**
 * Like tokenBalance, with the block it was read at: { amount, slot }. `minSlot` makes the
 * provider answer from that block or a later one, or fail, so a read after a reconnect can't
 * go back in time. `slot` is null when the provider doesn't say. `accounts` are the token
 * accounts it added up.
 */
async function tokenBalanceAt(rpcUrl, wallet, mint, { fetch = globalThis.fetch, timeoutMs = 8000, minSlot = null } = {}) {
  const r = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTokenAccountsByOwner", params: [wallet, { mint }, { encoding: "jsonParsed", commitment: "confirmed", ...(minSlot === null ? {} : { minContextSlot: minSlot }) }] }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) throw new Error(`Solana answered ${r.status}`);
  const body = await r.json();
  if (body.error || !body.result || !Array.isArray(body.result.value)) throw new Error(`Solana: ${body.error ? body.error.message : "no answer"}`);
  let total = 0n;
  const accounts = [];
  for (const { account, pubkey } of body.result.value) {
    if (typeof pubkey === "string") accounts.push(pubkey);
    const info = account && account.data && account.data.parsed && account.data.parsed.info;
    const amount = info && info.tokenAmount && info.tokenAmount.amount;
    // Asked for by mint, so anything else here is an answer to a different question.
    if (!info || info.mint !== mint || info.owner !== wallet || typeof amount !== "string" || !/^\d{1,30}$/.test(amount)) throw new Error("Solana: not a token account for this mint");
    total += BigInt(amount);
  }
  const slot = body.result.context && Number.isInteger(body.result.context.slot) ? body.result.context.slot : null;
  return { amount: total, slot, accounts };
}

/**
 * The price of one whole token of `mint` in US dollars, and its decimals: { usd, decimals }, from
 * Jupiter's price API at `url` (its v3 answer, keyed by mint). Throws when it can't be asked or
 * the answer isn't one.
 */
async function tokenPrice(url, mint, { fetch = globalThis.fetch, timeoutMs = 8000 } = {}) {
  const r = await fetch(`${url}?ids=${mint}`, { signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw new Error(`the price service answered ${r.status}`);
  const body = await r.json();
  const p = body && body[mint];
  if (!p || !(typeof p.usdPrice === "number" && Number.isFinite(p.usdPrice) && p.usdPrice > 0) || !(Number.isInteger(p.decimals) && p.decimals >= 0 && p.decimals <= 18)) {
    throw new Error("the price service has no price for this token");
  }
  return { usd: p.usdPrice, decimals: p.decimals };
}

/** A token amount in its smallest unit as whole tokens, as a sentence says it: "0.5", "12". */
const wholeOf = (amount, decimals) => {
  const text = (Number(amount) / 10 ** decimals).toFixed(Math.min(decimals, 6));
  return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
};

/** "$50", "$12.50": a dollar amount as a sentence says it. */
const dollars = (v) => `$${Number.isInteger(v) ? v : v.toFixed(2)}`;
/** What a wallet's NEURON is worth, as a sentence says it. */
const worth = (v) => (v < 0.01 ? "less than $0.01" : `about $${v.toFixed(2)}`);

function answerOf(told) {
  const answer = told && typeof told === "object" ? { amount: told.amount, slot: told.slot ?? null, covered: told.covered } : { amount: told, slot: null };
  if (typeof answer.amount !== "bigint" || answer.amount < 0n) throw new Error("not an amount");
  return answer;
}

// ---- passes ------------------------------------------------------------------------------------

class Holders {
  /**
   * `balance(wallet)` resolves to the wallet's amount (a BigInt), or to { amount, slot, covered }
   * with the block it was read at, or rejects when Solana can't be asked. `chain()` is the
   * chain's genesis blockhash now. `minUsd`: the least a wallet's NEURON has to be worth, in US
   * dollars (null: any amount), from `minFrom` (a time in ms; null: from the start), priced by
   * `price()`, which resolves to { usd, decimals } or rejects.
   * `limits` override LIMITS; `now` is the clock. `log` is told, at most once a minute, when
   * Solana or the price can't be asked.
   *
   * `testDay`: { ms, minWhole }, for `ms` after a wallet first signs in, `minWhole` whole NEURON
   * (of `decimals`) is enough whatever the dollar minimum; null: no test day. `seenFile`
   * keeps when each wallet first signed in across restarts, the newest `seenMax` of them (a
   * wallet dropped from the record would get a new test day). `onWatch(wallet)` is told which
   * wallets a feed (watch.cjs) has to watch, and may answer (a promise of) false when it
   * couldn't be confirmed, so that wallet's balance is read again by age, and `onChange(wallet, ok)` when a wallet with a
   * pass starts or stops passing.
   *
   * `locksFile` keeps each wallet's lock (the tokens it has to keep holding) and the prices of
   * the last day across restarts.
   */
  constructor({ balance, chain, mint = NEURON_MINT, minUsd = null, minFrom = null, price = null, limits = {}, now = Date.now, log = () => {}, testDay = null, decimals = 6, seenFile = null, seenMax = 100_000, passesFile = null, locksFile = null, onWatch = () => {}, onChange = () => {} }) {
    if (testDay !== null && !(testDay.ms > 0 && testDay.minWhole > 0)) throw new Error("holders: a test day has a length and a minimum above zero");
    if (minUsd !== null && !(typeof minUsd === "number" && Number.isFinite(minUsd) && minUsd > 0)) throw new Error(`holders: the minimum is a number of dollars above zero, not ${minUsd}`);
    if (minUsd !== null && typeof price !== "function") throw new Error("holders: a minimum in dollars needs a price");
    if (minFrom !== null && !Number.isFinite(minFrom)) throw new Error(`holders: the minimum starts at a time, not ${minFrom}`);
    this.balance = balance;
    this.minUsd = minUsd;
    this.minFrom = minFrom;
    this.price = price;
    this.priced = null; // { at, usd, decimals }: the last price
    this.pricing = null; // the price being asked for, shared
    this.priceSaidAt = -Infinity;
    this.chain = typeof chain === "function" ? chain : () => chain;
    this.mint = mint;
    this.L = { ...LIMITS, ...limits };
    this.now = now;
    this.passes = new Map(); // a pass's sha256 -> { wallet, until }, oldest first
    this.balances = new Map(); // wallet -> { at, amount, slot, live }: the newest balance known
    this.asking = new Map(); // wallet -> the lookup under way, shared by everyone waiting on it
    this.lookups = []; // times of the last minute's lookups
    this.seen = new Map(); // signature taken -> its message's time: a sign-in can't be sent twice
    this.byClient = new Map(); // client -> times of its recent sign-ins
    this.log = log;
    this.asked = 0; // lookups sent to Solana since the start
    this.failed = 0; // and how many of them got no answer
    this.saidAt = -Infinity; // when `log` was last told of one
    this.testDay = testDay;
    this.decimals = decimals;
    this.onWatch = onWatch;
    this.onChange = onChange;
    this.watching = false; // a feed tells every change of a watched wallet's balance as it happens
    this.unknown = false; // Solana can't be reached by any provider
    this.pending = new Set(); // wallets signing in now
    this.standing = new Map(); // wallet with a pass -> whether it passed last time it was looked at
    this.firstSeen = new Map(); // wallet -> when it first signed in
    this.polled = new Set(); // wallets whose balance changes can't all be told: read again by age
    this.unheard = new Set(); // wallets no open connection of the feed watches now: read again by age too
    this.seenFile = seenFile;
    this.seenMax = seenMax;
    this.seenLines = 0;
    if (seenFile && fs.existsSync(seenFile)) {
      for (const line of fs.readFileSync(seenFile, "utf8").split("\n")) {
        const [wallet, at] = line.split(" ");
        if (wallet && Number.isFinite(Number(at))) {
          this.firstSeen.delete(wallet);
          this.firstSeen.set(wallet, Number(at));
          this.seenLines += 1;
        }
      }
      this.trimSeen();
    }
    this.passesFile = passesFile;
    this.loadPasses();
    this.locks = new Map(); // wallet -> the tokens it keeps passing with (a BigInt), oldest first
    this.samples = []; // [at, usd]: the prices of the last day, at most one per priceMs, oldest first
    this.locksFile = locksFile;
    this.loadLocks();
  }

  loadLocks() {
    if (!this.locksFile || !fs.existsSync(this.locksFile)) return;
    try {
      const kept = JSON.parse(fs.readFileSync(this.locksFile, "utf8"));
      for (const [wallet, amount] of kept.locks) {
        if (typeof wallet === "string" && typeof amount === "string" && /^\d{1,30}$/.test(amount)) this.locks.set(wallet, BigInt(amount));
      }
      for (const [at, usd] of kept.samples) if (Number.isFinite(at) && usd > 0) this.samples.push([at, usd]);
      this.trimLocks();
    } catch (e) {
      this.log(`holders: the locks kept in ${this.locksFile} couldn't be read (${e.message}); wallets qualify again`);
    }
  }

  saveLocks() {
    if (!this.locksFile) return;
    const next = `${this.locksFile}.next`;
    try {
      fs.writeFileSync(next, JSON.stringify({ locks: [...this.locks].map(([w, a]) => [w, a.toString()]), samples: this.samples }));
      fs.renameSync(next, this.locksFile);
    } catch (e) {
      this.log(`holders: the locks couldn't be kept in ${this.locksFile} (${e.message})`);
    }
  }

  trimLocks() {
    while (this.locks.size > this.L.locksMax) this.locks.delete(this.locks.keys().next().value);
    const from = this.now() - this.L.meanMs;
    while (this.samples.length && this.samples[0][0] < from) this.samples.shift();
  }

  /** The price a wallet qualifies on: the mean of the last day's prices, or null with none. */
  meanUsd() {
    this.trimLocks();
    return this.samples.length ? this.samples.reduce((sum, [, usd]) => sum + usd, 0) / this.samples.length : null;
  }

  /** Whether `wallet` still holds its lock. One that holds less loses it. */
  keepsLock(wallet, amount) {
    const lock = this.locks.get(wallet);
    if (lock === undefined) return false;
    if (amount >= lock) return true;
    this.locks.delete(wallet);
    this.saveLocks();
    return false;
  }

  /**
   * What `amount` of NEURON is worth at the mean price (`last`: the price now, for its decimals
   * and for when there is no mean). A wallet it qualifies gets a lock: the tokens worth `min`.
   */
  qualify(wallet, amount, min, last) {
    const usd = this.meanUsd() ?? last.usd;
    const value = (Number(amount) / 10 ** last.decimals) * usd;
    if (value >= min) {
      // Never above what it holds, which rounding in the division could otherwise make it.
      const need = BigInt(Math.ceil((min / usd) * 10 ** last.decimals));
      this.locks.set(wallet, need < amount ? need : amount);
      this.trimLocks();
      this.saveLocks();
    }
    return value;
  }

  loadPasses() {
    if (!this.passesFile || !fs.existsSync(this.passesFile)) return;
    try {
      const now = this.now();
      for (const [key, p] of JSON.parse(fs.readFileSync(this.passesFile, "utf8"))) {
        if (typeof key === "string" && p && typeof p.wallet === "string" && p.until > now) {
          this.passes.set(key, { wallet: p.wallet, until: p.until });
          this.readByAge(p.wallet);
        }
      }
    } catch (e) {
      this.log(`holders: the passes kept in ${this.passesFile} couldn't be read (${e.message}); their wallets sign in again`);
    }
  }

  savePasses() {
    if (!this.passesFile) return;
    const next = `${this.passesFile}.next`;
    try {
      fs.writeFileSync(next, JSON.stringify([...this.passes]));
      fs.renameSync(next, this.passesFile);
    } catch (e) {
      this.log(`holders: the passes couldn't be kept in ${this.passesFile} (${e.message})`);
    }
  }

  /** How things stand, for /feed/health. */
  info() {
    return { mint: this.mint, passes: this.passes.size, watching: this.watching, unknown: this.unknown, asked: this.asked, failed: this.failed, minUsd: this.minimum(), usdPrice: this.priced ? this.priced.usd : null };
  }

  /** The minimum in dollars that applies now, or null when any amount counts. */
  minimum() {
    return this.minUsd !== null && (this.minFrom === null || this.now() >= this.minFrom) ? this.minUsd : null;
  }

  /** The rule, for the page: {} for any amount, or { minUsd, minFrom } (minFrom an ISO time or null). */
  rule() {
    return this.minUsd === null ? {} : { minUsd: this.minUsd, minFrom: this.minFrom === null ? null : new Date(this.minFrom).toISOString() };
  }

  /** Step one: the message for the wallet to sign. */
  prepare({ wallet } = {}) {
    if (!walletBytes(wallet)) throw new HolderError("wallet", 400, "That isn't a Solana wallet address.");
    return buildSignIn({ wallet, chain: this.chain(), time: new Date(this.now()).toISOString() });
  }

  /**
   * Step two: the signed message. Checks it (nothing from step one is remembered), asks
   * Solana what the wallet holds, and gives a holder a pass: { pass, wallet, until }.
   */
  async signIn({ message, signature } = {}, client = "?") {
    const m = parseSignIn(message);
    if (!m) throw new HolderError("message", 400, "That isn't a sign-in this page made. Try again.");
    if (m.chain !== this.chain()) throw new HolderError("chain", 400, "That sign-in was made for another chain. Try again.");
    const now = this.now();
    const at = Date.parse(m.time);
    if (!(at >= now - this.L.freshMs && at <= now + this.L.aheadMs)) throw new HolderError("stale", 400, "That took too long to sign. Try again.");
    if (!verifySignature(message, signature, m.wallet)) throw new HolderError("signature", 400, "The signature doesn't match the wallet.");
    if (this.seen.has(signature)) throw new HolderError("again", 400, "That sign-in was already used. Sign in again.");
    const mine = (this.byClient.get(client) || []).filter((t) => now - t < 600_000);
    this.byClient.set(client, mine);
    if (mine.length >= this.L.clientPer10Min) throw new HolderError("rate", 429, "That's a lot of sign-ins from one place. Try again in a few minutes.", 300);
    mine.push(now);
    this.seen.set(signature, at);
    this.markSeen(m.wallet, now);
    this.pending.add(m.wallet);
    let held;
    try {
      let confirmed;
      try {
        confirmed = await this.onWatch(m.wallet);
      } catch (_) {
        confirmed = false;
      }
      if (confirmed === false) this.readByAge(m.wallet);
      held = await this.holding(m.wallet, this.L.retryMs);
    } finally {
      this.pending.delete(m.wallet);
    }
    if (!held.ok) throw new HolderError("none", 403, short(held, ""));
    this.standing.set(m.wallet, true);
    return { ...this.grant(m.wallet), minUsd: held.min };
  }

  markSeen(wallet, now) {
    if (this.firstSeen.has(wallet)) return;
    this.firstSeen.set(wallet, now);
    this.trimSeen();
    if (!this.seenFile) return;
    try {
      fs.appendFileSync(this.seenFile, `${wallet} ${now}\n`);
      this.seenLines += 1;
      if (this.seenLines > 2 * this.seenMax) {
        fs.writeFileSync(this.seenFile, [...this.firstSeen].map(([w, t]) => `${w} ${t}\n`).join(""));
        this.seenLines = this.firstSeen.size;
      }
    } catch (e) {
      this.log(`holders: couldn't keep when a wallet first signed in (${e.message})`);
    }
  }

  trimSeen() {
    while (this.firstSeen.size > this.seenMax) this.firstSeen.delete(this.firstSeen.keys().next().value);
  }

  testDayOf(wallet) {
    const first = this.firstSeen.get(wallet);
    return this.testDay !== null && first !== undefined && this.now() - first < this.testDay.ms;
  }

  needRaw() {
    return BigInt(Math.round(this.testDay.minWhole * 10 ** this.decimals));
  }

  watchedWallets() {
    const out = new Set(this.pending);
    for (const { wallet } of this.passes.values()) out.add(wallet);
    return [...out];
  }

  isWatched(wallet) {
    if (this.pending.has(wallet)) return true;
    for (const p of this.passes.values()) if (p.wallet === wallet) return true;
    return false;
  }

  /** The feed (watch.cjs) is telling every change of a watched wallet's balance as it happens. */
  setWatching(on) {
    this.watching = on === true;
  }

  /** Solana can't be reached by any provider: what is known stands, and nothing is asked. */
  setUnknown(on) {
    this.unknown = on === true;
  }

  /** No connection of the feed watches this wallet now, so its balance is read again once it is old. */
  readByAge(wallet) {
    this.unheard.add(wallet);
    const known = this.balances.get(wallet);
    if (known) known.live = false;
  }

  /** The feed watches this wallet, so a balance told or read from now on stands until the next change. */
  trustFeed(wallet) {
    this.unheard.delete(wallet);
  }

  isTold(wallet) {
    return this.watching && !this.polled.has(wallet) && !this.unheard.has(wallet);
  }

  isOlder(wallet, slot) {
    const known = this.balances.get(wallet);
    return Boolean(known) && typeof known.slot === "number" && typeof slot === "number" && slot < known.slot;
  }

  keep(wallet, amount, slot) {
    this.balances.set(wallet, { at: this.now(), amount, slot: typeof slot === "number" ? slot : null, live: this.isTold(wallet) });
  }

  /**
   * A balance told by a provider: `amount` (a BigInt) at block `slot`. An older block's is
   * ignored. `covered` is false when some of it sits in a token account the feed doesn't watch.
   * A wallet with a pass that stops or starts passing is told to `onChange` at once.
   */
  observe(wallet, amount, slot = null, covered = true) {
    if (typeof amount !== "bigint" || amount < 0n) return;
    if (covered === false) this.polled.add(wallet);
    if (this.isOlder(wallet, slot)) return;
    this.keep(wallet, amount, slot);
    this.judge(wallet);
  }

  /** Keeps what a lookup answered, unless a newer balance is known. `before` is what was known when it was sent. */
  keepAnswer(wallet, amount, slot, before) {
    const known = this.balances.get(wallet);
    const toldSince = slot === null && known && known.slot !== null && known !== before;
    if (toldSince || this.isOlder(wallet, slot)) return known.amount;
    this.keep(wallet, amount, slot);
    return amount;
  }

  /** Whether the wallet passes by what is known now: true, false, or null when that isn't known. */
  passing(wallet) {
    const known = this.balances.get(wallet);
    if (!known) return null;
    if (this.testDayOf(wallet)) return known.amount >= this.needRaw();
    const min = this.minimum();
    if (min === null) return known.amount > 0n;
    if (this.keepsLock(wallet, known.amount)) return true;
    if (known.amount === 0n) return false;
    if (!this.priced) return null;
    return this.qualify(wallet, known.amount, min, this.priced) >= min;
  }

  judge(wallet) {
    if (!this.standing.has(wallet)) return;
    const ok = this.passing(wallet);
    if (ok === null || ok === this.standing.get(wallet)) return;
    this.standing.set(wallet, ok);
    this.onChange(wallet, ok);
  }

  /** Reads every wallet with a pass again, for when Solana is reachable again after a while. */
  async recheck() {
    await Promise.all(
      [...this.standing.keys()].map(async (wallet) => {
        try {
          this.asked += 1;
          const before = this.balances.get(wallet);
          const { amount, slot, covered } = answerOf(await this.balance(wallet));
          if (covered === false) this.polled.add(wallet);
          this.keepAnswer(wallet, amount, slot, before);
          this.judge(wallet);
        } catch (e) {
          this.failed += 1;
        }
      }),
    );
  }

  /** Reads the price now, whatever its age, and judges every wallet with a pass by it. */
  async reprice() {
    if (this.price) {
      try {
        await this.priceNow(true);
      } catch (e) {
        return;
      }
    }
    for (const wallet of [...this.standing.keys()]) this.judge(wallet);
  }

  grant(wallet) {
    const now = this.now();
    const own = [...this.passes].filter(([, p]) => p.wallet === wallet);
    while (own.length >= this.L.perWallet) this.passes.delete(own.shift()[0]);
    while (this.passes.size >= this.L.passesMax) this.passes.delete(this.passes.keys().next().value);
    const pass = crypto.randomBytes(24).toString("base64url");
    const until = now + this.L.passMs;
    this.passes.set(passKey(pass), { wallet, until });
    this.savePasses();
    return { pass, wallet, until };
  }

  /**
   * The wallet `pass` was given to, if the pass still stands and the wallet still holds NEURON.
   * Throws a HolderError otherwise: `pass` (sign in again), `none` (the wallet holds none
   * now), `lookup` (Solana couldn't be asked).
   */
  async check(pass) {
    const key = typeof pass === "string" && pass.length <= 64 ? passKey(pass) : null;
    const p = key ? this.passes.get(key) : null;
    if (p && p.until <= this.now()) this.passes.delete(key);
    if (!p || p.until <= this.now()) throw new HolderError("pass", 401, "Sign in with your wallet again to use this model.");
    const held = await this.holding(p.wallet, this.L.recheckMs);
    if (!held.ok) throw new HolderError("none", 403, short(held, " now"));
    return p.wallet;
  }

  /**
   * Whether `wallet` holds enough: { ok, amount, min, value } (`value` in dollars, when the
   * minimum applies and the wallet holds some). Throws a HolderError when it can't be told.
   */
  async holding(wallet, maxAgeMs) {
    const amount = await this.amountOf(wallet, maxAgeMs);
    if (this.testDayOf(wallet)) {
      const need = this.needRaw();
      return { ok: amount >= need, amount, min: null, value: null, testDay: { holds: wholeOf(amount, this.decimals), needs: this.testDay.minWhole } };
    }
    const min = this.minimum();
    if (min !== null && this.keepsLock(wallet, amount)) return { ok: true, amount, min, value: null };
    if (min === null || amount === 0n) return { ok: amount > 0n, amount, min, value: null };
    const value = this.qualify(wallet, amount, min, await this.priceNow());
    return { ok: value >= min, amount, min, value };
  }

  /**
   * What `wallet` holds, going by an answer from Solana no older than `maxAgeMs`. While Solana
   * can't be asked, a holder's last answer stands for `graceMs`.
   */
  async amountOf(wallet, maxAgeMs) {
    const now = this.now();
    const known = this.balances.get(wallet);
    if (known && now - known.at < maxAgeMs) return known.amount;
    if (known && known.live && this.isTold(wallet) && this.isWatched(wallet)) return known.amount;
    if (this.unknown) {
      if (known) return known.amount;
      throw new HolderError("lookup", 503, "Solana couldn't be asked about the wallet just now. Try again in a minute.", 60);
    }
    const stands = known && known.amount > 0n && now - known.at < maxAgeMs + this.L.graceMs;
    let asking = this.asking.get(wallet);
    if (!asking) {
      this.lookups = this.lookups.filter((t) => now - t < 60_000);
      if (this.lookups.length >= this.L.lookupsPerMin) {
        if (stands) return known.amount;
        throw new HolderError("busy", 503, "A lot of wallets are being checked right now. Try again in a minute.", 60);
      }
      this.lookups.push(now);
      this.asked += 1;
      asking = Promise.resolve()
        .then(() => this.balance(wallet))
        .catch((e) => {
          this.failed += 1;
          if (now - this.saidAt >= 60_000) {
            this.saidAt = now;
            this.log(`holders: Solana couldn't be asked what a wallet holds (${e && e.message}); ${this.failed} of ${this.asked} lookups have had no answer`);
          }
          throw e;
        })
        .finally(() => this.asking.delete(wallet));
      this.asking.set(wallet, asking);
    }
    let amount;
    let slot;
    try {
      const answer = answerOf(await asking);
      if (answer.covered === false) this.polled.add(wallet);
      ({ amount, slot } = answer);
    } catch (_) {
      if (stands) return (this.balances.get(wallet) || known).amount;
      throw new HolderError("lookup", 503, "Solana couldn't be asked about the wallet just now. Try again in a minute.", 60);
    }
    return this.keepAnswer(wallet, amount, slot, known);
  }

  /** The price, no older than `priceMs`; while it can't be asked, the last one stands for `graceMs`. */
  async priceNow(force = false) {
    const now = this.now();
    const last = this.priced;
    if (!force && last && now - last.at < this.L.priceMs) return last;
    if (!this.pricing) {
      this.pricing = Promise.resolve()
        .then(() => this.price())
        .then((p) => {
          if (!p || !(p.usd > 0) || !Number.isInteger(p.decimals)) throw new Error("not a price");
          this.priced = { at: this.now(), usd: p.usd, decimals: p.decimals };
          const newest = this.samples[this.samples.length - 1];
          if (!newest || this.priced.at - newest[0] >= this.L.priceMs) {
            this.samples.push([this.priced.at, p.usd]);
            this.trimLocks();
            this.saveLocks();
          }
          return this.priced;
        })
        .finally(() => (this.pricing = null));
    }
    try {
      return await this.pricing;
    } catch (e) {
      if (now - this.priceSaidAt >= 60_000) {
        this.priceSaidAt = now;
        this.log(`holders: NEURON's price couldn't be asked (${e && e.message})${last ? `; the one from ${Math.round((now - last.at) / 60_000)} min ago stands` : ""}`);
      }
      if (last && now - last.at < this.L.priceMs + this.L.graceMs) return last;
      throw new HolderError("price", 503, "NEURON's price couldn't be checked just now. Try again in a minute.", 60);
    }
  }

  /** Drops what has run out; call it every minute or so. */
  sweep() {
    const now = this.now();
    const passes = this.passes.size;
    for (const [key, p] of this.passes) if (p.until <= now) this.passes.delete(key);
    if (this.passes.size !== passes) this.savePasses();
    const keep = Math.max(this.L.recheckMs, this.L.retryMs) + this.L.graceMs;
    const watched = new Set(this.watchedWallets());
    for (const wallet of this.standing.keys()) if (!watched.has(wallet)) this.standing.delete(wallet);
    for (const wallets of [this.polled, this.unheard]) for (const wallet of wallets) if (!watched.has(wallet)) wallets.delete(wallet);
    for (const [wallet, b] of this.balances) if (now - b.at >= keep && !(b.live && watched.has(wallet))) this.balances.delete(wallet);
    for (const [client, times] of this.byClient) if (!times.some((t) => now - t < 600_000)) this.byClient.delete(client);
    // A signature is remembered for as long as its message would still be taken.
    for (const [signature, at] of this.seen) if (at < now - this.L.freshMs) this.seen.delete(signature);
  }
}

/** Why a wallet isn't let in, worded for the person (`now`: " now" while a pass is in use). */
function short({ amount, min, value, testDay }, now) {
  if (testDay) {
    const has = amount === 0n ? `doesn't hold any NEURON${now ? " right now" : ""}` : `holds ${testDay.holds} NEURON${now}`;
    return `This wallet ${has}. During its test day the model is open to wallets that hold at least ${testDay.needs} NEURON.`;
  }
  if (min === null) return `This wallet doesn't hold any NEURON${now ? " right now" : ""}. The model is open to wallets that do.`;
  const holds = amount === 0n ? `doesn't hold any NEURON${now ? " right now" : ""}` : `holds ${worth(value)} of NEURON${now}`;
  return `This wallet ${holds}. The model is open to wallets that hold at least ${dollars(min)} of it.`;
}

module.exports = { Holders, HolderError, NEURON_MINT, LIMITS, buildSignIn, parseSignIn, tokenBalance, tokenBalanceAt, tokenPrice };
