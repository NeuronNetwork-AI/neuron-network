import type { Holders } from "../../wallet-gate/index.ts";
import { readVerdicts, type Verdict, writeVerdicts } from "./kept-verdicts.ts";

const OVERDUE_MS = 10 * 60_000;

export type LenderBalances = { followLenders: Holders["followLenders"]; lenderVerdict: (wallet: string) => Promise<{ ok: boolean }> };
export type LenderStatus = { linked: number; notReadYet: number; overdue: number };
type Parts = { holders: LenderBalances; file: string | null; now: () => number; log: (line: string) => void };

export class LenderChecks {
  readonly #parts: Parts;
  #verdicts: Map<string, Verdict>;
  #wallets: string[] = [];
  #overdueSaid = 0;

  constructor(parts: Parts) {
    this.#parts = parts;
    this.#verdicts = readVerdicts(parts.file, parts.log);
  }

  passes(wallet: string): boolean | undefined {
    return this.#verdicts.get(wallet)?.passes;
  }

  async refresh(wallets: string[]): Promise<void> {
    const { holders, file, log } = this.#parts;
    this.#wallets = wallets;
    this.#verdicts = new Map([...this.#verdicts].filter(([wallet]) => wallets.includes(wallet)));
    holders.followLenders(wallets);
    await Promise.all(this.#longestUnreadFirst().map((wallet) => this.#read(wallet)));
    writeVerdicts(file, this.#verdicts, log);
    this.#sayOverdue();
  }

  status(): LenderStatus {
    const known = this.#wallets.map((wallet) => this.#verdicts.get(wallet)).filter((verdict) => verdict !== undefined);
    const now = this.#parts.now();
    return { linked: this.#wallets.length, notReadYet: this.#wallets.length - known.length, overdue: known.filter(({ at }) => now - at > OVERDUE_MS).length };
  }

  #longestUnreadFirst(): string[] {
    const readAt = (wallet: string): number => this.#verdicts.get(wallet)?.at ?? 0;
    return this.#wallets.toSorted((a, b) => readAt(a) - readAt(b));
  }

  async #read(wallet: string): Promise<void> {
    const { holders, now } = this.#parts;
    const verdict = await holders.lenderVerdict(wallet).catch(() => null);
    if (verdict) this.#verdicts.set(wallet, { passes: verdict.ok, at: now() });
  }

  #sayOverdue(): void {
    const { overdue } = this.status();
    if (overdue === this.#overdueSaid) return;
    this.#overdueSaid = overdue;
    const { log } = this.#parts;
    log(overdue ? `lending: ${overdue} linked wallets' balances couldn't be read for over 10 minutes; what was last read stands` : "lending: every linked wallet's balance is read again");
  }
}
