// Who holds NEURON, for the model on the Terminal page that is kept for holders (terminal.cjs,
// HOLDER_MODEL; site/terminal/).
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
"use strict";

const crypto = require("crypto");
const { walletBytes, verifySignature } = require("./asks.cjs");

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
  graceMs: 60 * 60_000, // how long a holder's last balance stands while Solana can't be asked
  clientPer10Min: 10, // sign-ins from one address on the network
  lookupsPerMin: 120, // balance lookups in a minute, everyone's together
  perWallet: 5, // passes one wallet has at once (its devices)
  passesMax: 20_000, // passes kept, everyone's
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
async function tokenBalance(rpcUrl, wallet, mint, { fetch = globalThis.fetch, timeoutMs = 8000 } = {}) {
  const r = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTokenAccountsByOwner", params: [wallet, { mint }, { encoding: "jsonParsed", commitment: "confirmed" }] }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) throw new Error(`Solana answered ${r.status}`);
  const body = await r.json();
  if (body.error || !body.result || !Array.isArray(body.result.value)) throw new Error(`Solana: ${body.error ? body.error.message : "no answer"}`);
  let total = 0n;
  for (const { account } of body.result.value) {
    const info = account && account.data && account.data.parsed && account.data.parsed.info;
    const amount = info && info.tokenAmount && info.tokenAmount.amount;
    // Asked for by mint, so anything else here is an answer to a different question.
    if (!info || info.mint !== mint || info.owner !== wallet || typeof amount !== "string" || !/^\d{1,30}$/.test(amount)) throw new Error("Solana: not a token account for this mint");
    total += BigInt(amount);
  }
  return total;
}

// ---- passes ------------------------------------------------------------------------------------

class Holders {
  /**
   * `balance(wallet)` resolves to the wallet's amount (a BigInt) or rejects when Solana can't
   * be asked. `chain()` is the chain's genesis blockhash now. `limits` override LIMITS; `now`
   * is the clock. `log` is told, at most once a minute, when Solana can't be asked.
   */
  constructor({ balance, chain, mint = NEURON_MINT, limits = {}, now = Date.now, log = () => {} }) {
    this.balance = balance;
    this.chain = typeof chain === "function" ? chain : () => chain;
    this.mint = mint;
    this.L = { ...LIMITS, ...limits };
    this.now = now;
    this.passes = new Map(); // pass -> { wallet, until }, oldest first
    this.balances = new Map(); // wallet -> { at, amount }: the last answer from Solana
    this.asking = new Map(); // wallet -> the lookup under way, shared by everyone waiting on it
    this.lookups = []; // times of the last minute's lookups
    this.seen = new Map(); // signature taken -> its message's time: a sign-in can't be sent twice
    this.byClient = new Map(); // client -> times of its recent sign-ins
    this.log = log;
    this.asked = 0; // lookups sent to Solana since the start
    this.failed = 0; // and how many of them got no answer
    this.saidAt = -Infinity; // when `log` was last told of one
  }

  /** How things stand, for /feed/health and the page. */
  info() {
    return { mint: this.mint, passes: this.passes.size, asked: this.asked, failed: this.failed };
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
    if (!(await this.holding(m.wallet, this.L.retryMs))) throw new HolderError("none", 403, "This wallet doesn't hold any NEURON. The model is open to wallets that do.");
    return this.grant(m.wallet);
  }

  grant(wallet) {
    const now = this.now();
    const own = [...this.passes].filter(([, p]) => p.wallet === wallet);
    while (own.length >= this.L.perWallet) this.passes.delete(own.shift()[0]);
    while (this.passes.size >= this.L.passesMax) this.passes.delete(this.passes.keys().next().value);
    const pass = crypto.randomBytes(24).toString("base64url");
    const until = now + this.L.passMs;
    this.passes.set(pass, { wallet, until });
    return { pass, wallet, until };
  }

  /**
   * The wallet `pass` was given to, if the pass still stands and the wallet still holds NEURON.
   * Throws a HolderError otherwise: `pass` (sign in again), `none` (the wallet holds none
   * now), `lookup` (Solana couldn't be asked).
   */
  async check(pass) {
    const p = typeof pass === "string" && pass.length <= 64 ? this.passes.get(pass) : null;
    if (p && p.until <= this.now()) this.passes.delete(pass);
    if (!p || p.until <= this.now()) throw new HolderError("pass", 401, "Sign in with your wallet again to use this model.");
    if (!(await this.holding(p.wallet, this.L.recheckMs))) throw new HolderError("none", 403, "This wallet doesn't hold any NEURON right now. The model is open to wallets that do.");
    return p.wallet;
  }

  /**
   * Whether `wallet` holds any, going by an answer from Solana no older than `maxAgeMs`.
   * While Solana can't be asked, a holder's last answer stands for `graceMs`.
   */
  async holding(wallet, maxAgeMs) {
    const now = this.now();
    const known = this.balances.get(wallet);
    if (known && now - known.at < maxAgeMs) return known.amount > 0n;
    const stands = known && known.amount > 0n && now - known.at < maxAgeMs + this.L.graceMs;
    let asking = this.asking.get(wallet);
    if (!asking) {
      this.lookups = this.lookups.filter((t) => now - t < 60_000);
      if (this.lookups.length >= this.L.lookupsPerMin) {
        if (stands) return true;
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
    try {
      amount = await asking;
      if (typeof amount !== "bigint" || amount < 0n) throw new Error("not an amount");
    } catch (_) {
      if (stands) return true;
      throw new HolderError("lookup", 503, "Solana couldn't be asked about the wallet just now. Try again in a minute.", 60);
    }
    this.balances.set(wallet, { at: this.now(), amount });
    return amount > 0n;
  }

  /** Drops what has run out; call it every minute or so. */
  sweep() {
    const now = this.now();
    for (const [pass, p] of this.passes) if (p.until <= now) this.passes.delete(pass);
    const keep = Math.max(this.L.recheckMs, this.L.retryMs) + this.L.graceMs;
    for (const [wallet, b] of this.balances) if (now - b.at >= keep) this.balances.delete(wallet);
    for (const [client, times] of this.byClient) if (!times.some((t) => now - t < 600_000)) this.byClient.delete(client);
    // A signature is remembered for as long as its message would still be taken.
    for (const [signature, at] of this.seen) if (at < now - this.L.freshMs) this.seen.delete(signature);
  }
}

module.exports = { Holders, HolderError, NEURON_MINT, LIMITS, buildSignIn, parseSignIn, tokenBalance };
