import { HolderError } from "./holder-error.ts";
import { type Limits, MINUTE_MS } from "./limits.ts";
import type { Lookups } from "./lookups.ts";
import { type Log, messageOf } from "./outside.ts";
import type { ToldBalance } from "./solana-balance.ts";

export type ReadWallet = (wallet: string) => Promise<bigint | ToldBalance>;

type Known = { at: number; amount: bigint; slot: number | null; live: boolean };
type Answer = { amount: bigint; slot: number | null; covered: boolean | undefined };

const notAsked = (): HolderError => new HolderError("lookup", 503, "Solana couldn't be asked about the wallet just now. Try again in a minute.", 60);

function answerOf(told: bigint | ToldBalance): Answer {
  const answer = typeof told === "object" && told !== null ? { amount: told.amount, slot: told.slot ?? null, covered: told.covered } : { amount: told, slot: null, covered: undefined };
  if (typeof answer.amount !== "bigint" || answer.amount < 0n) throw new Error("not an amount");
  return answer;
}

export class Balances {
  readonly known = new Map<string, Known>();
  watching = false;
  unknown = false;
  asked = 0;
  failed = 0;
  #read: ReadWallet;
  #isInUse: (wallet: string) => boolean;
  #now: () => number;
  #limits: Limits;
  #log: Log;
  #asking = new Map<string, Promise<bigint | ToldBalance>>();
  #uncovered = new Set<string>();
  #unheard = new Set<string>();
  #saidAt = -Infinity;

  constructor({ read, isInUse, now, limits, log }: { read: ReadWallet; isInUse: (wallet: string) => boolean; now: () => number; limits: Limits; log: Log }) {
    this.#read = read;
    this.#isInUse = isInUse;
    this.#now = now;
    this.#limits = limits;
    this.#log = log;
  }

  readByAge(wallet: string): void {
    this.#unheard.add(wallet);
    const known = this.known.get(wallet);
    if (known) known.live = false;
  }

  trustFeed(wallet: string): void {
    this.#unheard.delete(wallet);
  }

  #isTold(wallet: string): boolean {
    return this.watching && !this.#uncovered.has(wallet) && !this.#unheard.has(wallet);
  }

  #isOlder(wallet: string, slot: number | null): boolean {
    const newest = this.known.get(wallet)?.slot ?? null;
    return newest !== null && slot !== null && slot < newest;
  }

  #keep(wallet: string, amount: bigint, slot: number | null): void {
    this.known.set(wallet, { at: this.#now(), amount, slot, live: this.#isTold(wallet) });
  }

  observe(wallet: string, { amount, slot, covered }: Answer): boolean {
    if (typeof amount !== "bigint" || amount < 0n) return false;
    if (covered === false) this.#uncovered.add(wallet);
    if (this.#isOlder(wallet, slot)) return false;
    this.#keep(wallet, amount, slot);
    return true;
  }

  #keepAnswer(wallet: string, { amount, slot, covered }: Answer, before: Known | undefined): bigint {
    if (covered === false) this.#uncovered.add(wallet);
    const known = this.known.get(wallet);
    const toldSince = slot === null && known !== before && known !== undefined && known.slot !== null;
    if (known && (toldSince || this.#isOlder(wallet, slot))) return known.amount;
    this.#keep(wallet, amount, slot);
    return amount;
  }

  async readAgain(wallet: string, onRead: () => void): Promise<void> {
    this.asked += 1;
    const before = this.known.get(wallet);
    try {
      this.#keepAnswer(wallet, answerOf(await this.#read(wallet)), before);
      onRead();
    } catch {
      this.failed += 1;
    }
  }

  async amountOf(wallet: string, maxAgeMs: number, lookups: Lookups): Promise<bigint> {
    const before = this.known.get(wallet);
    const stands = before !== undefined && (this.unknown || (before.amount > 0n && this.#now() - before.at < maxAgeMs + this.#limits.graceMs));
    try {
      return await this.freshAmountOf(wallet, maxAgeMs, lookups);
    } catch (error) {
      if (stands) return (this.known.get(wallet) ?? before).amount;
      throw error;
    }
  }

  async freshAmountOf(wallet: string, maxAgeMs: number, lookups: Lookups): Promise<bigint> {
    const known = this.known.get(wallet);
    if (known && this.#isFresh(wallet, known, maxAgeMs)) return known.amount;
    if (this.unknown) throw notAsked();
    const underWay = this.#asking.get(wallet);
    if (!underWay && !lookups.take()) throw new HolderError("busy", 503, "A lot of wallets are being checked right now. Try again in a minute.", 60);
    let answer: Answer;
    try {
      answer = answerOf(await (underWay ?? this.#ask(wallet, this.#now())));
    } catch {
      throw notAsked();
    }
    return this.#keepAnswer(wallet, answer, known);
  }

  #isFresh(wallet: string, known: Known, maxAgeMs: number): boolean {
    const isToldLive = known.live && this.#isTold(wallet) && this.#isInUse(wallet);
    return isToldLive || this.#now() - known.at < maxAgeMs;
  }

  #ask(wallet: string, now: number): Promise<bigint | ToldBalance> {
    this.asked += 1;
    const asking = Promise.resolve()
      .then(() => this.#read(wallet))
      .catch((e: unknown) => {
        this.failed += 1;
        this.#say(e, now);
        throw e;
      })
      .finally(() => this.#asking.delete(wallet));
    this.#asking.set(wallet, asking);
    return asking;
  }

  #say(error: unknown, now: number): void {
    if (now - this.#saidAt < MINUTE_MS) return;
    this.#saidAt = now;
    this.#log(`holders: Solana couldn't be asked what a wallet holds (${messageOf(error)}); ${this.failed} of ${this.asked} lookups have had no answer`);
  }

  sweep(inUse: Set<string>): void {
    const now = this.#now();
    const keptMs = Math.max(this.#limits.recheckMs, this.#limits.retryMs) + this.#limits.graceMs;
    for (const wallets of [this.#uncovered, this.#unheard]) for (const wallet of wallets) if (!inUse.has(wallet)) wallets.delete(wallet);
    for (const [wallet, known] of this.known) if (now - known.at >= keptMs && !(known.live && inUse.has(wallet))) this.known.delete(wallet);
  }
}
