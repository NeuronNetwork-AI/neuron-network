import fs from "node:fs";
import type { Limits } from "./limits.ts";
import { fieldOf, listOf, type Log, messageOf } from "./outside.ts";
import type { Price } from "./token-price.ts";
import { AMOUNT } from "./token-accounts.ts";
import { writeWhole } from "./whole-file.ts";

export class Locks {
  #tokens = new Map<string, bigint>();
  #prices: [at: number, usd: number][] = [];
  #file: string | null;
  #now: () => number;
  #limits: Limits;
  #log: Log;

  constructor({ file, now, limits, log }: { file: string | null; now: () => number; limits: Limits; log: Log }) {
    this.#file = file;
    this.#now = now;
    this.#limits = limits;
    this.#log = log;
    if (file && fs.existsSync(file)) this.#load(file);
  }

  #load(file: string): void {
    try {
      const kept: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
      for (const entry of listOf(fieldOf(kept, "locks"), "kept.locks")) {
        const [wallet, tokens] = listOf(entry, "a lock");
        if (typeof wallet === "string" && typeof tokens === "string" && AMOUNT.test(tokens)) this.#tokens.set(wallet, BigInt(tokens));
      }
      for (const entry of listOf(fieldOf(kept, "samples"), "kept.samples")) {
        const [at, usd] = listOf(entry, "a price");
        if (typeof at === "number" && Number.isFinite(at) && typeof usd === "number" && usd > 0) this.#prices.push([at, usd]);
      }
      this.#trim();
    } catch (e) {
      this.#log(`holders: the locks kept in ${file} couldn't be read (${messageOf(e)}); wallets qualify again`);
    }
  }

  #save(): void {
    if (!this.#file) return;
    try {
      writeWhole(this.#file, JSON.stringify({ locks: [...this.#tokens].map(([wallet, tokens]) => [wallet, tokens.toString()]), samples: this.#prices }));
    } catch (e) {
      this.#log(`holders: the locks couldn't be kept in ${this.#file} (${messageOf(e)})`);
    }
  }

  #trim(): void {
    for (const wallet of this.#tokens.keys()) {
      if (this.#tokens.size <= this.#limits.locksMax) break;
      this.#tokens.delete(wallet);
    }
    const from = this.#now() - this.#limits.meanMs;
    while (this.#prices[0] && this.#prices[0][0] < from) this.#prices.shift();
  }

  addPrice(at: number, usd: number): void {
    const newest = this.#prices.at(-1);
    if (newest && at - newest[0] < this.#limits.priceMs) return;
    this.#prices.push([at, usd]);
    this.#trim();
    this.#save();
  }

  #meanUsd(): number | null {
    this.#trim();
    return this.#prices.length ? this.#prices.reduce((sum, [, usd]) => sum + usd, 0) / this.#prices.length : null;
  }

  keeps(wallet: string, amount: bigint): boolean {
    const tokens = this.#tokens.get(wallet);
    if (tokens === undefined) return false;
    if (amount >= tokens) return true;
    this.#tokens.delete(wallet);
    this.#save();
    return false;
  }

  qualify(wallet: string, amount: bigint, { minUsd, price }: { minUsd: number; price: Price }): number {
    const usd = this.#meanUsd() ?? price.usd;
    const unitsPerToken = 10 ** price.decimals;
    const worthUsd = (Number(amount) / unitsPerToken) * usd;
    if (worthUsd >= minUsd) {
      const needed = BigInt(Math.ceil((minUsd / usd) * unitsPerToken));
      this.#tokens.set(wallet, needed < amount ? needed : amount);
      this.#trim();
      this.#save();
    }
    return worthUsd;
  }
}
