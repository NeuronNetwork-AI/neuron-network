import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { ed25519 } from "@noble/curves/ed25519";
import { Keypair } from "@solana/web3.js";
import { Holders, type HoldersOptions, type SignedIn } from "../holders.ts";
import type { Limits } from "../limits.ts";
import type { Price } from "../token-price.ts";

export const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";
export const SITE = "https://neuronnetwork.dev";
export const START = Date.parse("2026-12-21T14:00:00.000Z");
export const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;

export type KeptLocks = { locks: [wallet: string, tokens: string][]; samples: [at: number, usd: number][] };

export const notYet = (): never => assert.fail("called before the test was given it");
export const anyBalance = (read: (wallet: string) => unknown): HoldersOptions["balance"] => read as HoldersOptions["balance"];
export const anyPrice = (read: () => unknown): (() => Promise<Price>) => read as () => Promise<Price>;

export function itemAt<T>(list: readonly T[], index: number): T {
  const item = list[index];
  assert.ok(item !== undefined, `nothing at ${index}`);
  return item;
}

export const newWallet = (): string => Keypair.generate().publicKey.toBase58();

export const signatureOf = (keypair: Keypair, message: string): string => Buffer.from(ed25519.sign(Buffer.from(message), keypair.secretKey.slice(0, 32))).toString("base64");

export function signIn(holders: Holders, keypair = Keypair.generate(), client = "1.1.1.1"): Promise<SignedIn> {
  const message = holders.prepare({ wallet: keypair.publicKey.toBase58() }).sign;
  return holders.signIn({ message, signature: signatureOf(keypair, message) }, client);
}

export function scratch(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-gate-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export type Bench = {
  dir: string;
  file: string;
  clock: { t: number };
  market: { usd: number; down: boolean };
  held: Map<string, bigint>;
  said: string[];
  start: (locksFile?: string, more?: Partial<HoldersOptions>) => Holders;
  enters: (holders: Holders, amount: bigint, wallet?: string) => Promise<{ wallet: string; ok: boolean }>;
};

export function setup(t: TestContext, { limits = {} }: { limits?: Partial<Limits> } = {}): Bench {
  const dir = scratch(t);
  const file = path.join(dir, "holder-locks.json");
  const clock = { t: START };
  const market = { usd: 1, down: false };
  const held = new Map<string, bigint>();
  const said: string[] = [];
  const price = async () => {
    if (market.down) throw new Error("no answer");
    return { usd: market.usd, decimals: 2 };
  };
  const balance = async (wallet: string): Promise<bigint> => held.get(wallet) ?? 0n;
  const start = (locksFile = file, more: Partial<HoldersOptions> = {}): Holders => new Holders({ site: "https://neuronnetwork.dev", chain: () => CHAIN, now: () => clock.t, balance, price, minUsd: 50, limits, locksFile, log: (m) => said.push(m), ...more });
  const enters = async (holders: Holders, amount: bigint, wallet = newWallet()): Promise<{ wallet: string; ok: boolean }> => {
    held.set(wallet, amount);
    return { wallet, ok: (await holders.holding(wallet, 0)).ok };
  };
  return { dir, file, clock, market, held, said, start, enters };
}
