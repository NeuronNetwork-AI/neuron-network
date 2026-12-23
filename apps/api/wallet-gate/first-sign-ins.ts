import fs from "node:fs";
import { type Log, messageOf } from "./outside.ts";

export const WALLETS_KEPT = 100_000;

export class FirstSignIns {
  #at = new Map<string, number>();
  #file: string | null;
  #most: number;
  #log: Log;
  #lines = 0;

  constructor({ file, most = WALLETS_KEPT, log }: { file: string | null; most?: number; log: Log }) {
    this.#file = file;
    this.#most = most;
    this.#log = log;
    if (file && fs.existsSync(file)) this.#load(file);
  }

  #load(file: string): void {
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      const [wallet, at] = line.split(" ");
      if (!wallet || !Number.isFinite(Number(at))) continue;
      this.#at.delete(wallet);
      this.#at.set(wallet, Number(at));
      this.#lines += 1;
    }
    this.#trim();
  }

  of(wallet: string): number | undefined {
    return this.#at.get(wallet);
  }

  add(wallet: string, at: number): void {
    if (this.#at.has(wallet)) return;
    this.#at.set(wallet, at);
    this.#trim();
    if (this.#file) this.#append(this.#file, wallet, at);
  }

  #append(file: string, wallet: string, at: number): void {
    try {
      fs.appendFileSync(file, `${wallet} ${at}\n`);
      this.#lines += 1;
      if (this.#lines > 2 * this.#most) {
        fs.writeFileSync(file, [...this.#at].map(([w, t]) => `${w} ${t}\n`).join(""));
        this.#lines = this.#at.size;
      }
    } catch (e) {
      this.#log(`holders: couldn't keep when a wallet first signed in (${messageOf(e)})`);
    }
  }

  #trim(): void {
    for (const wallet of this.#at.keys()) {
      if (this.#at.size <= this.#most) return;
      this.#at.delete(wallet);
    }
  }
}
