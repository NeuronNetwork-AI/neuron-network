import crypto from "node:crypto";
import fs from "node:fs";
import type { Limits } from "./limits.ts";
import { fieldOf, listOf, type Log, messageOf } from "./outside.ts";
import { writeWhole } from "./whole-file.ts";

const PASS_BYTES = 24;
const PASS_MAX_CHARS = 64;

export type GivenPass = { pass: string; wallet: string; until: number };

type Held = { wallet: string; until: number };
export type PassesOptions = { file: string | null; now: () => number; limits: Limits; log: Log; keepsPlace?: () => ReadonlySet<string> };

const hashOf = (pass: string): string => crypto.createHash("sha256").update(pass).digest("base64url");

export class Passes {
  #byHash = new Map<string, Held>();
  #file: string | null;
  #now: () => number;
  #limits: Limits;
  #log: Log;
  #keepsPlace: () => ReadonlySet<string>;

  constructor({ file, now, limits, log, keepsPlace = () => new Set() }: PassesOptions) {
    this.#file = file;
    this.#now = now;
    this.#limits = limits;
    this.#log = log;
    this.#keepsPlace = keepsPlace;
    if (file && fs.existsSync(file)) this.#load(file);
  }

  #load(file: string): void {
    try {
      const now = this.#now();
      const kept: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
      for (const entry of listOf(kept, "JSON.parse(...)")) {
        const [hash, held] = listOf(entry, "a pass");
        const wallet = fieldOf(held, "wallet");
        const until = fieldOf(held, "until");
        if (typeof hash === "string" && typeof wallet === "string" && typeof until === "number" && until > now) this.#byHash.set(hash, { wallet, until });
      }
    } catch (e) {
      this.#log(`holders: the passes kept in ${file} couldn't be read (${messageOf(e)}); their wallets sign in again`);
    }
  }

  #save(): void {
    if (!this.#file) return;
    try {
      writeWhole(this.#file, JSON.stringify([...this.#byHash]));
    } catch (e) {
      this.#log(`holders: the passes couldn't be kept in ${this.#file} (${messageOf(e)})`);
    }
  }

  get size(): number {
    return this.#byHash.size;
  }

  wallets(): Set<string> {
    return new Set([...this.#byHash.values()].map(({ wallet }) => wallet));
  }

  isHeldBy(wallet: string): boolean {
    for (const held of this.#byHash.values()) if (held.wallet === wallet) return true;
    return false;
  }

  give(wallet: string): GivenPass {
    const now = this.#now();
    this.#makeRoomFor(wallet);
    const pass = crypto.randomBytes(PASS_BYTES).toString("base64url");
    const until = now + this.#limits.passMs;
    this.#byHash.set(hashOf(pass), { wallet, until });
    this.#save();
    return { pass, wallet, until };
  }

  endAllOf(wallet: string): void {
    for (const [hash, held] of this.#byHash) if (held.wallet === wallet) this.#byHash.delete(hash);
    this.#save();
  }

  #makeRoomFor(wallet: string): void {
    const own = [...this.#byHash].filter(([, held]) => held.wallet === wallet).map(([hash]) => hash);
    const over = own.length - this.#limits.perWallet + 1;
    if (over > 0) for (const hash of own.slice(0, over)) this.#byHash.delete(hash);
    if (this.#byHash.size >= this.#limits.passesMax) this.#endTheFirstToGo();
  }

  #endTheFirstToGo(): void {
    const keepsPlace = this.#keepsPlace();
    const oldestFirst = [...this.#byHash].map(([hash, { wallet }]) => ({ hash, isLast: keepsPlace.has(wallet) }));
    const inOrder = [...oldestFirst.filter(({ isLast }) => !isLast), ...oldestFirst.filter(({ isLast }) => isLast)];
    for (const { hash } of inOrder.slice(0, this.#byHash.size - this.#limits.passesMax + 1)) this.#byHash.delete(hash);
  }

  walletOf(pass: unknown): string | null {
    if (typeof pass !== "string" || pass.length > PASS_MAX_CHARS) return null;
    const hash = hashOf(pass);
    const held = this.#byHash.get(hash);
    if (!held) return null;
    if (held.until > this.#now()) return held.wallet;
    this.#byHash.delete(hash);
    return null;
  }

  sweep(): void {
    const now = this.#now();
    const before = this.#byHash.size;
    for (const [hash, held] of this.#byHash) if (held.until <= now) this.#byHash.delete(hash);
    if (this.#byHash.size !== before) this.#save();
  }
}
