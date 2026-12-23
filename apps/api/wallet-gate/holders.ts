import crypto from "node:crypto";
import fs from "node:fs";
import { verifySignature, walletBytes } from "../signatures/index.ts";
import { fieldOf, messageOf } from "./outside.ts";

export const NEURON_MINT = "9qaj3NxuBaxCAvFg6PeJyhVwBdyn35fTx6z4bmSApump";

const HEADER = "Neuron Network: sign in as a NEURON holder";
const FOOTER = "Signing this costs nothing and moves no funds. It shows that this wallet is yours.";
const AMOUNT = /^\d{1,30}$/;

export const LIMITS = {
  freshMs: 5 * 60_000,
  aheadMs: 60_000,
  passMs: 24 * 3600_000,
  recheckMs: 10 * 60_000,
  retryMs: 20_000,
  graceMs: 60 * 60_000,
  priceMs: 60_000,
  clientPer10Min: 10,
  lookupsPerMin: 120,
  perWallet: 5,
  passesMax: 20_000,
  meanMs: 24 * 3600_000,
  locksMax: 100_000,
};

export type Limits = typeof LIMITS;
export type Log = (line: string) => void;
export type Price = { usd: number; decimals: number };
export type Told = { amount: bigint; slot?: number | null | undefined; covered?: boolean | undefined };
export type TestDay = { ms: number; minWhole: number };
export type SignInFields = { wallet: string; chain: string; time: string };
export type SignedIn = { pass: string; wallet: string; until: number; minUsd: number | null };
export type GateRuleShown = { minUsd?: number; minFrom?: string | null };
export type HoldersInfo = { mint: string; passes: number; watching: boolean; unknown: boolean; asked: number; failed: number; minUsd: number | null; usdPrice: number | null };

type Fetch = typeof globalThis.fetch;
type Pass = { wallet: string; until: number };
type Priced = Price & { at: number };
type Known = { at: number; amount: bigint; slot: number | null; live: boolean };
type Answer = { amount: bigint; slot: number | null; covered: boolean | undefined };
type Held = { ok: boolean; amount: bigint; min: number | null; value: number | null; testDay?: { holds: string; needs: number } };

export type HoldersOptions = {
  balance: (wallet: string) => Promise<bigint | Told>;
  chain: string | (() => string);
  mint?: string;
  minUsd?: number | null;
  minFrom?: number | null;
  price?: (() => Promise<Price>) | null;
  limits?: Partial<Limits>;
  now?: () => number;
  log?: Log;
  testDay?: TestDay | null;
  decimals?: number;
  seenFile?: string | null;
  seenMax?: number;
  passesFile?: string | null;
  locksFile?: string | null;
  onWatch?: (wallet: string) => unknown;
  onChange?: (wallet: string, ok: boolean) => void;
};

export class HolderError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryIn: number | undefined;
  constructor(code: string, status: number, message: string, retryIn?: number) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryIn = retryIn;
  }
}

const passKey = (pass: string): string => crypto.createHash("sha256").update(pass).digest("base64url");

export function buildSignIn({ wallet, chain, time }: SignInFields): string {
  return `${HEADER}\n\nWallet: ${wallet}\nChain: ${chain}\nTime: ${time}\n\n${FOOTER}`;
}

const SIGN_IN = new RegExp(`^${HEADER}\\n\\nWallet: ([1-9A-HJ-NP-Za-km-z]{32,44})\\nChain: ([1-9A-HJ-NP-Za-km-z]{32,44})\\nTime: (\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z)\\n\\n${FOOTER}$`);

export function parseSignIn(message: unknown): SignInFields | null {
  const [, wallet, chain, time] = (typeof message === "string" && message.length < 600 && SIGN_IN.exec(message)) || [];
  return wallet && chain && time ? { wallet, chain, time } : null;
}

export async function tokenBalance(rpcUrl: string, wallet: string, mint: string, options: { fetch?: Fetch; timeoutMs?: number; minSlot?: number | null } = {}): Promise<bigint> {
  return (await tokenBalanceAt(rpcUrl, wallet, mint, options)).amount;
}

export async function tokenBalanceAt(rpcUrl: string, wallet: string, mint: string, { fetch = globalThis.fetch, timeoutMs = 8000, minSlot = null }: { fetch?: Fetch; timeoutMs?: number; minSlot?: number | null } = {}): Promise<{ amount: bigint; slot: number | null; accounts: string[] }> {
  const r = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTokenAccountsByOwner", params: [wallet, { mint }, { encoding: "jsonParsed", commitment: "confirmed", ...(minSlot === null ? {} : { minContextSlot: minSlot }) }] }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) throw new Error(`Solana answered ${r.status}`);
  const body: unknown = await r.json();
  const error = fieldOf(body, "error");
  const result = fieldOf(body, "result");
  const held = fieldOf(result, "value");
  if (error || !Array.isArray(held)) throw new Error(`Solana: ${error ? messageOf(error) : "no answer"}`);
  let total = 0n;
  const accounts: string[] = [];
  for (const entry of held as unknown[]) {
    const pubkey = fieldOf(entry, "pubkey");
    if (typeof pubkey === "string") accounts.push(pubkey);
    const info = fieldOf(fieldOf(fieldOf(fieldOf(entry, "account"), "data"), "parsed"), "info");
    const amount = fieldOf(fieldOf(info, "tokenAmount"), "amount");
    if (fieldOf(info, "mint") !== mint || fieldOf(info, "owner") !== wallet || typeof amount !== "string" || !AMOUNT.test(amount)) throw new Error("Solana: not a token account for this mint");
    total += BigInt(amount);
  }
  const slot = fieldOf(fieldOf(result, "context"), "slot");
  return { amount: total, slot: typeof slot === "number" && Number.isInteger(slot) ? slot : null, accounts };
}

export async function tokenPrice(url: string, mint: string, { fetch = globalThis.fetch, timeoutMs = 8000 }: { fetch?: Fetch; timeoutMs?: number } = {}): Promise<Price> {
  const r = await fetch(`${url}?ids=${mint}`, { signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw new Error(`the price service answered ${r.status}`);
  const found = fieldOf(await r.json(), mint);
  const usd = fieldOf(found, "usdPrice");
  const decimals = fieldOf(found, "decimals");
  if (!(typeof usd === "number" && Number.isFinite(usd) && usd > 0) || !(typeof decimals === "number" && Number.isInteger(decimals) && decimals >= 0 && decimals <= 18)) {
    throw new Error("the price service has no price for this token");
  }
  return { usd, decimals };
}

const wholeOf = (amount: bigint, decimals: number): string => {
  const text = (Number(amount) / 10 ** decimals).toFixed(Math.min(decimals, 6));
  return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
};

const dollars = (v: number): string => `$${Number.isInteger(v) ? v : v.toFixed(2)}`;
const worth = (v: number): string => (v < 0.01 ? "less than $0.01" : `about $${v.toFixed(2)}`);

function answerOf(told: bigint | Told): Answer {
  const answer = typeof told === "object" && told !== null ? { amount: told.amount, slot: told.slot ?? null, covered: told.covered } : { amount: told, slot: null, covered: undefined };
  if (typeof answer.amount !== "bigint" || answer.amount < 0n) throw new Error("not an amount");
  return answer;
}

function listed(value: unknown, name: string): unknown[] {
  if (!Array.isArray(value)) throw new TypeError(`${name} is not iterable`);
  return value;
}

export class Holders {
  balance: (wallet: string) => Promise<bigint | Told>;
  minUsd: number | null;
  minFrom: number | null;
  price: (() => Promise<Price>) | null;
  priced: Priced | null = null;
  pricing: Promise<Priced> | null = null;
  priceSaidAt = -Infinity;
  chain: () => string;
  mint: string;
  L: Limits;
  now: () => number;
  passes = new Map<string, Pass>();
  balances = new Map<string, Known>();
  asking = new Map<string, Promise<bigint | Told>>();
  lookups: number[] = [];
  seen = new Map<string, number>();
  byClient = new Map<string, number[]>();
  log: Log;
  asked = 0;
  failed = 0;
  saidAt = -Infinity;
  testDay: TestDay | null;
  decimals: number;
  onWatch: (wallet: string) => unknown;
  onChange: (wallet: string, ok: boolean) => void;
  watching = false;
  unknown = false;
  pending = new Set<string>();
  standing = new Map<string, boolean>();
  firstSeen = new Map<string, number>();
  polled = new Set<string>();
  unheard = new Set<string>();
  seenFile: string | null;
  seenMax: number;
  seenLines = 0;
  passesFile: string | null;
  locks = new Map<string, bigint>();
  samples: [number, number][] = [];
  locksFile: string | null;

  constructor({ balance, chain, mint = NEURON_MINT, minUsd = null, minFrom = null, price = null, limits = {}, now = Date.now, log = () => {}, testDay = null, decimals = 6, seenFile = null, seenMax = 100_000, passesFile = null, locksFile = null, onWatch = () => {}, onChange = () => {} }: HoldersOptions) {
    if (testDay !== null && !(testDay.ms > 0 && testDay.minWhole > 0)) throw new Error("holders: a test day has a length and a minimum above zero");
    if (minUsd !== null && !(typeof minUsd === "number" && Number.isFinite(minUsd) && minUsd > 0)) throw new Error(`holders: the minimum is a number of dollars above zero, not ${minUsd}`);
    if (minUsd !== null && typeof price !== "function") throw new Error("holders: a minimum in dollars needs a price");
    if (minFrom !== null && !Number.isFinite(minFrom)) throw new Error(`holders: the minimum starts at a time, not ${minFrom}`);
    this.balance = balance;
    this.minUsd = minUsd;
    this.minFrom = minFrom;
    this.price = price;
    this.chain = typeof chain === "function" ? chain : () => chain;
    this.mint = mint;
    this.L = { ...LIMITS, ...limits };
    this.now = now;
    this.log = log;
    this.testDay = testDay;
    this.decimals = decimals;
    this.onWatch = onWatch;
    this.onChange = onChange;
    this.seenFile = seenFile;
    this.seenMax = seenMax;
    this.loadSeen();
    this.passesFile = passesFile;
    this.loadPasses();
    this.locksFile = locksFile;
    this.loadLocks();
  }

  loadSeen(): void {
    if (!this.seenFile || !fs.existsSync(this.seenFile)) return;
    for (const line of fs.readFileSync(this.seenFile, "utf8").split("\n")) {
      const [wallet, at] = line.split(" ");
      if (wallet && Number.isFinite(Number(at))) {
        this.firstSeen.delete(wallet);
        this.firstSeen.set(wallet, Number(at));
        this.seenLines += 1;
      }
    }
    this.trimSeen();
  }

  loadLocks(): void {
    if (!this.locksFile || !fs.existsSync(this.locksFile)) return;
    try {
      const kept: unknown = JSON.parse(fs.readFileSync(this.locksFile, "utf8"));
      for (const entry of listed(fieldOf(kept, "locks"), "kept.locks")) {
        const [wallet, amount] = listed(entry, "a lock");
        if (typeof wallet === "string" && typeof amount === "string" && AMOUNT.test(amount)) this.locks.set(wallet, BigInt(amount));
      }
      for (const entry of listed(fieldOf(kept, "samples"), "kept.samples")) {
        const [at, usd] = listed(entry, "a price");
        if (typeof at === "number" && Number.isFinite(at) && typeof usd === "number" && usd > 0) this.samples.push([at, usd]);
      }
      this.trimLocks();
    } catch (e) {
      this.log(`holders: the locks kept in ${this.locksFile} couldn't be read (${messageOf(e)}); wallets qualify again`);
    }
  }

  saveLocks(): void {
    if (!this.locksFile) return;
    const next = `${this.locksFile}.next`;
    try {
      fs.writeFileSync(next, JSON.stringify({ locks: [...this.locks].map(([w, a]) => [w, a.toString()]), samples: this.samples }));
      fs.renameSync(next, this.locksFile);
    } catch (e) {
      this.log(`holders: the locks couldn't be kept in ${this.locksFile} (${messageOf(e)})`);
    }
  }

  trimLocks(): void {
    for (const wallet of this.locks.keys()) {
      if (this.locks.size <= this.L.locksMax) break;
      this.locks.delete(wallet);
    }
    const from = this.now() - this.L.meanMs;
    while (this.samples[0] && this.samples[0][0] < from) this.samples.shift();
  }

  meanUsd(): number | null {
    this.trimLocks();
    return this.samples.length ? this.samples.reduce((sum, [, usd]) => sum + usd, 0) / this.samples.length : null;
  }

  keepsLock(wallet: string, amount: bigint): boolean {
    const lock = this.locks.get(wallet);
    if (lock === undefined) return false;
    if (amount >= lock) return true;
    this.locks.delete(wallet);
    this.saveLocks();
    return false;
  }

  qualify(wallet: string, amount: bigint, min: number, last: Price): number {
    const usd = this.meanUsd() ?? last.usd;
    const value = (Number(amount) / 10 ** last.decimals) * usd;
    if (value >= min) {
      const need = BigInt(Math.ceil((min / usd) * 10 ** last.decimals));
      this.locks.set(wallet, need < amount ? need : amount);
      this.trimLocks();
      this.saveLocks();
    }
    return value;
  }

  loadPasses(): void {
    if (!this.passesFile || !fs.existsSync(this.passesFile)) return;
    try {
      const now = this.now();
      const kept: unknown = JSON.parse(fs.readFileSync(this.passesFile, "utf8"));
      for (const entry of listed(kept, "JSON.parse(...)")) {
        const [key, pass] = listed(entry, "a pass");
        const wallet = fieldOf(pass, "wallet");
        const until = fieldOf(pass, "until");
        if (typeof key === "string" && typeof wallet === "string" && typeof until === "number" && until > now) {
          this.passes.set(key, { wallet, until });
          this.readByAge(wallet);
        }
      }
    } catch (e) {
      this.log(`holders: the passes kept in ${this.passesFile} couldn't be read (${messageOf(e)}); their wallets sign in again`);
    }
  }

  savePasses(): void {
    if (!this.passesFile) return;
    const next = `${this.passesFile}.next`;
    try {
      fs.writeFileSync(next, JSON.stringify([...this.passes]));
      fs.renameSync(next, this.passesFile);
    } catch (e) {
      this.log(`holders: the passes couldn't be kept in ${this.passesFile} (${messageOf(e)})`);
    }
  }

  info(): HoldersInfo {
    return { mint: this.mint, passes: this.passes.size, watching: this.watching, unknown: this.unknown, asked: this.asked, failed: this.failed, minUsd: this.minimum(), usdPrice: this.priced ? this.priced.usd : null };
  }

  minimum(): number | null {
    return this.minUsd !== null && (this.minFrom === null || this.now() >= this.minFrom) ? this.minUsd : null;
  }

  rule(): GateRuleShown {
    return this.minUsd === null ? {} : { minUsd: this.minUsd, minFrom: this.minFrom === null ? null : new Date(this.minFrom).toISOString() };
  }

  prepare({ wallet }: { wallet?: unknown } = {}): string {
    if (typeof wallet !== "string" || !walletBytes(wallet)) throw new HolderError("wallet", 400, "That isn't a Solana wallet address.");
    return buildSignIn({ wallet, chain: this.chain(), time: new Date(this.now()).toISOString() });
  }

  async signIn({ message, signature }: { message?: unknown; signature?: unknown } = {}, client = "?"): Promise<SignedIn> {
    const m = parseSignIn(message);
    if (!m || typeof message !== "string") throw new HolderError("message", 400, "That isn't a sign-in this page made. Try again.");
    if (m.chain !== this.chain()) throw new HolderError("chain", 400, "That sign-in was made for another chain. Try again.");
    const now = this.now();
    const at = Date.parse(m.time);
    if (!(at >= now - this.L.freshMs && at <= now + this.L.aheadMs)) throw new HolderError("stale", 400, "That took too long to sign. Try again.");
    if (typeof signature !== "string" || !verifySignature(message, signature, m.wallet)) throw new HolderError("signature", 400, "The signature doesn't match the wallet.");
    if (this.seen.has(signature)) throw new HolderError("again", 400, "That sign-in was already used. Sign in again.");
    const mine = (this.byClient.get(client) || []).filter((t) => now - t < 600_000);
    this.byClient.set(client, mine);
    if (mine.length >= this.L.clientPer10Min) throw new HolderError("rate", 429, "That's a lot of sign-ins from one place. Try again in a few minutes.", 300);
    mine.push(now);
    this.seen.set(signature, at);
    this.markSeen(m.wallet, now);
    this.pending.add(m.wallet);
    let held: Held;
    try {
      let confirmed: unknown;
      try {
        confirmed = await this.onWatch(m.wallet);
      } catch {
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

  markSeen(wallet: string, now: number): void {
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
      this.log(`holders: couldn't keep when a wallet first signed in (${messageOf(e)})`);
    }
  }

  trimSeen(): void {
    for (const wallet of this.firstSeen.keys()) {
      if (this.firstSeen.size <= this.seenMax) break;
      this.firstSeen.delete(wallet);
    }
  }

  testDayOf(wallet: string): boolean {
    const first = this.firstSeen.get(wallet);
    return this.testDay !== null && first !== undefined && this.now() - first < this.testDay.ms;
  }

  needRaw(testDay: TestDay): bigint {
    return BigInt(Math.round(testDay.minWhole * 10 ** this.decimals));
  }

  watchedWallets(): string[] {
    const out = new Set(this.pending);
    for (const { wallet } of this.passes.values()) out.add(wallet);
    return [...out];
  }

  isWatched(wallet: string): boolean {
    if (this.pending.has(wallet)) return true;
    for (const p of this.passes.values()) if (p.wallet === wallet) return true;
    return false;
  }

  setWatching(on: boolean): void {
    this.watching = on === true;
  }

  setUnknown(on: boolean): void {
    this.unknown = on === true;
  }

  readByAge(wallet: string): void {
    this.unheard.add(wallet);
    const known = this.balances.get(wallet);
    if (known) known.live = false;
  }

  trustFeed(wallet: string): void {
    this.unheard.delete(wallet);
  }

  isTold(wallet: string): boolean {
    return this.watching && !this.polled.has(wallet) && !this.unheard.has(wallet);
  }

  isOlder(wallet: string, slot: number | null): boolean {
    const known = this.balances.get(wallet);
    return known !== undefined && known.slot !== null && typeof slot === "number" && slot < known.slot;
  }

  keep(wallet: string, amount: bigint, slot: number | null): void {
    this.balances.set(wallet, { at: this.now(), amount, slot: typeof slot === "number" ? slot : null, live: this.isTold(wallet) });
  }

  observe(wallet: string, amount: bigint, slot: number | null = null, covered: boolean | undefined = true): void {
    if (typeof amount !== "bigint" || amount < 0n) return;
    if (covered === false) this.polled.add(wallet);
    if (this.isOlder(wallet, slot)) return;
    this.keep(wallet, amount, slot);
    this.judge(wallet);
  }

  keepAnswer(wallet: string, amount: bigint, slot: number | null, before: Known | undefined): bigint {
    const known = this.balances.get(wallet);
    const toldSince = slot === null && known !== undefined && known.slot !== null && known !== before;
    if (known && (toldSince || this.isOlder(wallet, slot))) return known.amount;
    this.keep(wallet, amount, slot);
    return amount;
  }

  passing(wallet: string): boolean | null {
    const known = this.balances.get(wallet);
    if (!known) return null;
    if (this.testDay && this.testDayOf(wallet)) return known.amount >= this.needRaw(this.testDay);
    const min = this.minimum();
    if (min === null) return known.amount > 0n;
    if (this.keepsLock(wallet, known.amount)) return true;
    if (known.amount === 0n) return false;
    if (!this.priced) return null;
    return this.qualify(wallet, known.amount, min, this.priced) >= min;
  }

  judge(wallet: string): void {
    if (!this.standing.has(wallet)) return;
    const ok = this.passing(wallet);
    if (ok === null || ok === this.standing.get(wallet)) return;
    this.standing.set(wallet, ok);
    this.onChange(wallet, ok);
  }

  async recheck(): Promise<void> {
    await Promise.all(
      [...this.standing.keys()].map(async (wallet) => {
        try {
          this.asked += 1;
          const before = this.balances.get(wallet);
          const { amount, slot, covered } = answerOf(await this.balance(wallet));
          if (covered === false) this.polled.add(wallet);
          this.keepAnswer(wallet, amount, slot, before);
          this.judge(wallet);
        } catch {
          this.failed += 1;
        }
      }),
    );
  }

  async reprice(): Promise<void> {
    if (this.price) {
      try {
        await this.priceNow(true);
      } catch {
        return;
      }
    }
    for (const wallet of [...this.standing.keys()]) this.judge(wallet);
  }

  grant(wallet: string): { pass: string; wallet: string; until: number } {
    const now = this.now();
    const own = [...this.passes].filter(([, p]) => p.wallet === wallet).map(([key]) => key);
    for (const key of own.slice(0, Math.max(0, own.length - this.L.perWallet + 1))) this.passes.delete(key);
    for (const key of this.passes.keys()) {
      if (this.passes.size < this.L.passesMax) break;
      this.passes.delete(key);
    }
    const pass = crypto.randomBytes(24).toString("base64url");
    const until = now + this.L.passMs;
    this.passes.set(passKey(pass), { wallet, until });
    this.savePasses();
    return { pass, wallet, until };
  }

  async check(pass: unknown): Promise<string> {
    const key = typeof pass === "string" && pass.length <= 64 ? passKey(pass) : null;
    const p = key === null ? undefined : this.passes.get(key);
    if (key !== null && p && p.until <= this.now()) this.passes.delete(key);
    if (!p || p.until <= this.now()) throw new HolderError("pass", 401, "Sign in with your wallet again to use this model.");
    const held = await this.holding(p.wallet, this.L.recheckMs);
    if (!held.ok) throw new HolderError("none", 403, short(held, " now"));
    return p.wallet;
  }

  async holding(wallet: string, maxAgeMs: number): Promise<Held> {
    const amount = await this.amountOf(wallet, maxAgeMs);
    if (this.testDay && this.testDayOf(wallet)) {
      return { ok: amount >= this.needRaw(this.testDay), amount, min: null, value: null, testDay: { holds: wholeOf(amount, this.decimals), needs: this.testDay.minWhole } };
    }
    const min = this.minimum();
    if (min !== null && this.keepsLock(wallet, amount)) return { ok: true, amount, min, value: null };
    if (min === null || amount === 0n) return { ok: amount > 0n, amount, min, value: null };
    const value = this.qualify(wallet, amount, min, await this.priceNow());
    return { ok: value >= min, amount, min, value };
  }

  async amountOf(wallet: string, maxAgeMs: number): Promise<bigint> {
    const now = this.now();
    const known = this.balances.get(wallet);
    if (known && now - known.at < maxAgeMs) return known.amount;
    if (known && known.live && this.isTold(wallet) && this.isWatched(wallet)) return known.amount;
    if (this.unknown) {
      if (known) return known.amount;
      throw new HolderError("lookup", 503, "Solana couldn't be asked about the wallet just now. Try again in a minute.", 60);
    }
    const stands = known !== undefined && known.amount > 0n && now - known.at < maxAgeMs + this.L.graceMs;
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
        .catch((e: unknown) => {
          this.failed += 1;
          if (now - this.saidAt >= 60_000) {
            this.saidAt = now;
            this.log(`holders: Solana couldn't be asked what a wallet holds (${messageOf(e)}); ${this.failed} of ${this.asked} lookups have had no answer`);
          }
          throw e;
        })
        .finally(() => this.asking.delete(wallet));
      this.asking.set(wallet, asking);
    }
    let answer: Answer;
    try {
      answer = answerOf(await asking);
      if (answer.covered === false) this.polled.add(wallet);
    } catch {
      if (stands) return (this.balances.get(wallet) || known).amount;
      throw new HolderError("lookup", 503, "Solana couldn't be asked about the wallet just now. Try again in a minute.", 60);
    }
    return this.keepAnswer(wallet, answer.amount, answer.slot, known);
  }

  async priceNow(force = false): Promise<Priced> {
    const now = this.now();
    const last = this.priced;
    if (!force && last && now - last.at < this.L.priceMs) return last;
    if (!this.pricing) {
      this.pricing = Promise.resolve()
        .then(() => {
          if (!this.price) throw new Error("not a price");
          return this.price();
        })
        .then((p) => {
          if (!p || !(p.usd > 0) || !Number.isInteger(p.decimals)) throw new Error("not a price");
          const priced = { at: this.now(), usd: p.usd, decimals: p.decimals };
          this.priced = priced;
          const newest = this.samples[this.samples.length - 1];
          if (!newest || priced.at - newest[0] >= this.L.priceMs) {
            this.samples.push([priced.at, p.usd]);
            this.trimLocks();
            this.saveLocks();
          }
          return priced;
        })
        .finally(() => {
          this.pricing = null;
        });
    }
    try {
      return await this.pricing;
    } catch (e) {
      if (now - this.priceSaidAt >= 60_000) {
        this.priceSaidAt = now;
        this.log(`holders: NEURON's price couldn't be asked (${messageOf(e)})${last ? `; the one from ${Math.round((now - last.at) / 60_000)} min ago stands` : ""}`);
      }
      if (last && now - last.at < this.L.priceMs + this.L.graceMs) return last;
      throw new HolderError("price", 503, "NEURON's price couldn't be checked just now. Try again in a minute.", 60);
    }
  }

  sweep(): void {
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
    for (const [signature, at] of this.seen) if (at < now - this.L.freshMs) this.seen.delete(signature);
  }
}

function short({ amount, min, value, testDay }: Held, now: string): string {
  if (testDay) {
    const has = amount === 0n ? `doesn't hold any NEURON${now ? " right now" : ""}` : `holds ${testDay.holds} NEURON${now}`;
    return `This wallet ${has}. During its test day the model is open to wallets that hold at least ${testDay.needs} NEURON.`;
  }
  if (min === null) return `This wallet doesn't hold any NEURON${now ? " right now" : ""}. The model is open to wallets that do.`;
  const holds = amount === 0n ? `doesn't hold any NEURON${now ? " right now" : ""}` : `holds ${worth(value ?? 0)} of NEURON${now}`;
  return `This wallet ${holds}. The model is open to wallets that hold at least ${dollars(min)} of it.`;
}
