import type { WordsToSign } from "../signatures/index.ts";
import { Balances, type ReadWallet } from "./balances.ts";
import { FirstSignIns, WALLETS_KEPT } from "./first-sign-ins.ts";
import { HolderError } from "./holder-error.ts";
import { LatestPrice } from "./latest-price.ts";
import { LIMITS, type Limits } from "./limits.ts";
import { Locks } from "./locks.ts";
import { Lookups } from "./lookups.ts";
import type { Log } from "./outside.ts";
import { type GivenPass, Passes } from "./passes.ts";
import { type SignedMessage, SignIns } from "./sign-ins.ts";
import { NEURON_MINT } from "./token-accounts.ts";
import type { Price } from "./token-price.ts";
import { type TestDay, testDayVerdict, type Verdict, whyTurnedAway } from "./verdict.ts";

const NEURON_DECIMALS = 6;
export const HOLDER_SIGN_IN = "Sign in as a NEURON holder. This shows that the wallet is yours. Signing costs nothing and moves no funds.";

export type SignedIn = GivenPass & { minUsd: number | null };
export type HoldersRule = { minUsd?: number; minFrom?: string | null };
export type HoldersInfo = { mint: string; passes: number; watching: boolean; unknown: boolean; asked: number; failed: number; minUsd: number | null; usdPrice: number | null };

export type HoldersOptions = {
  balance: ReadWallet;
  site: string;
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

function checkRule({ testDay, minUsd, price, minFrom }: { testDay: TestDay | null; minUsd: number | null; price: unknown; minFrom: number | null }): void {
  if (testDay !== null && !(testDay.ms > 0 && testDay.minWhole > 0)) throw new Error("holders: a test day has a length and a minimum above zero");
  if (minUsd !== null && !(typeof minUsd === "number" && Number.isFinite(minUsd) && minUsd > 0)) throw new Error(`holders: the minimum is a number of dollars above zero, not ${minUsd}`);
  if (minUsd !== null && typeof price !== "function") throw new Error("holders: a minimum in dollars needs a price");
  if (minFrom !== null && !Number.isFinite(minFrom)) throw new Error(`holders: the minimum starts at a time, not ${minFrom}`);
}

export class Holders {
  #mint: string;
  #minUsd: number | null;
  #minFrom: number | null;
  #testDay: TestDay | null;
  #decimals: number;
  #limits: Limits;
  #now: () => number;
  #onWatch: (wallet: string) => unknown;
  #onChange: (wallet: string, ok: boolean) => void;
  #signIns: SignIns;
  #firstSignIns: FirstSignIns;
  #passes: Passes;
  #locks: Locks;
  #balances: Balances;
  #price: LatestPrice | null;
  #lookups: { visitors: Lookups; lenders: Lookups };
  #signingIn = new Set<string>();
  #lenders = new Set<string>();
  #passed = new Map<string, boolean>();

  constructor({ balance, site, chain, mint = NEURON_MINT, minUsd = null, minFrom = null, price = null, limits = {}, now = Date.now, log = () => {}, testDay = null, decimals = NEURON_DECIMALS, seenFile = null, seenMax = WALLETS_KEPT, passesFile = null, locksFile = null, onWatch = () => {}, onChange = () => {} }: HoldersOptions) {
    checkRule({ testDay, minUsd, price, minFrom });
    this.#mint = mint;
    this.#minUsd = minUsd;
    this.#minFrom = minFrom;
    this.#testDay = testDay;
    this.#decimals = decimals;
    this.#limits = { ...LIMITS, ...limits };
    this.#now = now;
    this.#onWatch = onWatch;
    this.#onChange = onChange;
    const shared = { now, limits: this.#limits, log };
    this.#signIns = new SignIns({ ...shared, site, statement: HOLDER_SIGN_IN, chain: typeof chain === "function" ? chain : () => chain });
    this.#firstSignIns = new FirstSignIns({ file: seenFile, most: seenMax, log });
    this.#passes = new Passes({ ...shared, file: passesFile });
    this.#locks = new Locks({ ...shared, file: locksFile });
    this.#balances = new Balances({ ...shared, read: balance, isInUse: (wallet) => this.#signingIn.has(wallet) || this.#lenders.has(wallet) || this.#passes.isHeldBy(wallet) });
    this.#lookups = { visitors: new Lookups({ perMinute: this.#limits.lookupsPerMin, now }), lenders: new Lookups({ perMinute: this.#limits.lenderLookupsPerMin, now }) };
    this.#price = price && new LatestPrice({ ...shared, read: price, onPrice: (at, usd) => this.#locks.addPrice(at, usd) });
    for (const wallet of this.#passes.wallets()) this.#balances.readByAge(wallet);
  }

  info(): HoldersInfo {
    const { watching, unknown, asked, failed } = this.#balances;
    return { mint: this.#mint, passes: this.#passes.size, watching, unknown, asked, failed, minUsd: this.#minimum(), usdPrice: this.#price?.last?.usd ?? null };
  }

  rule(): HoldersRule {
    return this.#minUsd === null ? {} : { minUsd: this.#minUsd, minFrom: this.#minFrom === null ? null : new Date(this.#minFrom).toISOString() };
  }

  #minimum(): number | null {
    return this.#minFrom === null || this.#now() >= this.#minFrom ? this.#minUsd : null;
  }

  prepare({ wallet }: { wallet?: unknown } = {}): WordsToSign {
    return this.#signIns.wordsFor(wallet);
  }

  async signIn(signed: SignedMessage = {}, client = "?"): Promise<SignedIn> {
    const wallet = this.#signIns.walletThatSigned(signed, client);
    this.#firstSignIns.add(wallet, this.#now());
    this.#signingIn.add(wallet);
    let verdict: Verdict;
    try {
      await this.#watch(wallet);
      verdict = await this.holding(wallet, this.#limits.retryMs);
    } finally {
      this.#signingIn.delete(wallet);
    }
    if (!verdict.ok) throw new HolderError("none", 403, whyTurnedAway(verdict, { passInUse: false }));
    this.#passed.set(wallet, true);
    return { ...this.#passes.give(wallet), minUsd: verdict.min };
  }

  async #watch(wallet: string): Promise<void> {
    let isTaken: unknown;
    try {
      isTaken = await this.#onWatch(wallet);
    } catch {
      isTaken = false;
    }
    if (isTaken === false) this.#balances.readByAge(wallet);
  }

  followLenders(wallets: string[]): void {
    const added = wallets.filter((wallet) => !this.#lenders.has(wallet));
    this.#lenders = new Set(wallets);
    for (const wallet of added) void this.#watch(wallet);
  }

  async lenderVerdict(wallet: string): Promise<Verdict> {
    return this.#judge(wallet, await this.#balances.freshAmountOf(wallet, this.#limits.lenderAgeMs, this.#lookups.lenders));
  }

  async check(pass: unknown): Promise<string> {
    const wallet = this.#passes.walletOf(pass);
    if (wallet === null) throw new HolderError("pass", 401, "Sign in with your wallet again to use this model.");
    const verdict = await this.holding(wallet, this.#limits.recheckMs);
    if (!verdict.ok) throw new HolderError("none", 403, whyTurnedAway(verdict, { passInUse: true }));
    return wallet;
  }

  async holding(wallet: string, maxAgeMs: number): Promise<Verdict> {
    return this.#judge(wallet, await this.#balances.amountOf(wallet, maxAgeMs, this.#lookups.visitors));
  }

  async #judge(wallet: string, amount: bigint): Promise<Verdict> {
    const verdict = this.#withoutPrice(wallet, amount);
    if (!("needsPriceFor" in verdict)) return verdict;
    if (!this.#price) throw new Error("holders: a minimum in dollars needs a price");
    return this.#byPrice(wallet, amount, { minUsd: verdict.needsPriceFor, price: await this.#price.current() });
  }

  passing(wallet: string): boolean | null {
    const known = this.#balances.known.get(wallet);
    if (!known) return null;
    const verdict = this.#withoutPrice(wallet, known.amount);
    if (!("needsPriceFor" in verdict)) return verdict.ok;
    const price = this.#price?.last;
    return price ? this.#byPrice(wallet, known.amount, { minUsd: verdict.needsPriceFor, price }).ok : null;
  }

  #withoutPrice(wallet: string, amount: bigint): Verdict | { needsPriceFor: number } {
    if (this.#testDay && this.#isOnTestDay(wallet, this.#testDay)) return testDayVerdict(amount, this.#testDay.minWhole, this.#decimals);
    const min = this.#minimum();
    if (min === null) return { ok: amount > 0n, amount, min, value: null };
    if (this.#locks.keeps(wallet, amount)) return { ok: true, amount, min, value: null };
    return amount === 0n ? { ok: false, amount, min, value: null } : { needsPriceFor: min };
  }

  #byPrice(wallet: string, amount: bigint, worth: { minUsd: number; price: Price }): Verdict {
    const value = this.#locks.qualify(wallet, amount, worth);
    return { ok: value >= worth.minUsd, amount, min: worth.minUsd, value };
  }

  #isOnTestDay(wallet: string, testDay: TestDay): boolean {
    const first = this.#firstSignIns.of(wallet);
    return first !== undefined && this.#now() - first < testDay.ms;
  }

  watchedWallets(): string[] {
    return [...new Set([...this.#signingIn, ...this.#lenders, ...this.#passes.wallets()])];
  }

  setWatching(on: boolean): void {
    this.#balances.watching = on;
  }

  setUnknown(on: boolean): void {
    this.#balances.unknown = on;
  }

  readByAge(wallet: string): void {
    this.#balances.readByAge(wallet);
  }

  trustFeed(wallet: string): void {
    this.#balances.trustFeed(wallet);
  }

  observe(wallet: string, amount: bigint, slot: number | null = null, covered: boolean | undefined = true): void {
    if (this.#balances.observe(wallet, { amount, slot, covered })) this.#tellChange(wallet);
  }

  #tellChange(wallet: string): void {
    if (!this.#passed.has(wallet)) return;
    const ok = this.passing(wallet);
    if (ok === null || ok === this.#passed.get(wallet)) return;
    this.#passed.set(wallet, ok);
    this.#onChange(wallet, ok);
  }

  async recheck(): Promise<void> {
    await Promise.all([...this.#passed.keys()].map((wallet) => this.#balances.readAgain(wallet, () => this.#tellChange(wallet))));
  }

  async reprice(): Promise<void> {
    try {
      if (this.#price) await this.#price.refresh();
    } catch {
      return;
    }
    for (const wallet of [...this.#passed.keys()]) this.#tellChange(wallet);
  }

  sweep(): void {
    this.#passes.sweep();
    const inUse = new Set(this.watchedWallets());
    for (const wallet of this.#passed.keys()) if (!inUse.has(wallet)) this.#passed.delete(wallet);
    this.#balances.sweep(inUse);
    this.#signIns.sweep();
  }
}
