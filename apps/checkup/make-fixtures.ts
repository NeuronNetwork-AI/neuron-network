#!/usr/bin/env node
// Makes the check-up's test fixtures (apps/checkup/tests/fixtures/) from real wallets on mainnet: what the
// RPC said about each (its account, its token accounts, its history), cut down to what the
// check-up reads, with every person's trace taken out. The wallets are private people's, some
// of them drained, and this repository is public, so:
//   - every address that isn't a program, a sysvar or a well-known token (USDC, USDT, wrapped
//     SOL) is swapped for a made-up one: wallets, token accounts, the drainers' and poisoners'
//     addresses, other mints. Two addresses that begin with the same four characters still do
//     after the swap, and likewise at the end, so every lookalike the check-up finds is still
//     there, and no new one appears;
//   - signatures and blockhashes are swapped for made-up ones;
//   - times and slots move by the same amount for all, so the gaps between them stay.
// Amounts stay as they were. The tests (apps/checkup/tests/checkup.test.ts) check what the check-up
// finds in these.
//
//   HELIUS_API_KEY=... node apps/checkup/make-fixtures.ts <name> <wallet> [--only-handovers]
//
// --only-handovers keeps just the transactions where the wallet gave a permission away, for a
// wallet whose 500 transactions would make a large file.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import detect from "../site/checkup/detect.js";
import fix from "../site/checkup/fix.js";
import type { Account, Instruction, Transaction } from "../site/checkup/detect.js";
import { history, tokenAccounts } from "./server.ts";

const { decode, encode, isAddress } = fix;

const KEEP = new Set([
  detect.SYSTEM,
  detect.TOKEN,
  detect.TOKEN_2022,
  detect.WSOL,
  ...Object.keys(detect.STABLE),
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
  "ComputeBudget111111111111111111111111111111",
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo",
  "Stake11111111111111111111111111111111111111",
  "Vote111111111111111111111111111111111111111",
  "AddressLookupTab1e1111111111111111111111111",
  "BPFLoaderUpgradeab1e11111111111111111111111",
]);
const isSysvar = (a: string) => a.startsWith("Sysvar");

const seed = crypto.randomBytes(16);
const rand = (label: string) => crypto.createHash("sha256").update(seed).update(label).digest();
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** One made-up 4-character piece per real one, never the same piece for two real ones. A start
 *  piece keeps its first character: that sets how big the number an address spells is, so the
 *  made-up address can still be 32 bytes. */
function pieceMap(keepFirst: boolean): (real: string) => string {
  const to = new Map<string, string>();
  const used = new Set<string>();
  return (real) => {
    const made = to.get(real);
    if (made !== undefined) return made;
    for (let n = 0; ; n++) {
      const h = rand(`piece ${keepFirst} ${real} ${n}`);
      const p = (keepFirst ? real[0] : "") + Array.from(h.subarray(0, keepFirst ? 3 : 4), (b) => ALPHABET[b % 58]).join("");
      if (!used.has(p)) {
        used.add(p);
        to.set(real, p);
        return p;
      }
    }
  };
}
const starts = pieceMap(true);
const ends = pieceMap(false);
const swapped = new Map<string, string>();
let notAddresses = 0;
/** A made-up address for `a`: its start and end pieces swapped one for one and a random
 *  middle. It is 32 bytes where some middle makes it so (nearly always); else it's left as a
 *  string the check-up still compares the same way, and counted. */
function swap(a: string): string {
  const before = swapped.get(a);
  if (before !== undefined) return before;
  const s = starts(a.slice(0, 4));
  const e = ends(a.slice(-4));
  let out = "";
  for (let n = 0; n < 400; n++) {
    const h = Buffer.concat([rand(`address ${a} ${n}`), rand(`address2 ${a} ${n}`)]);
    out = s + Array.from(h, (b) => ALPHABET[b % 58]).join("").slice(0, a.length - 8) + e;
    if (isAddress(out)) break;
  }
  if (!isAddress(out)) notAddresses++;
  swapped.set(a, out);
  return out;
}
const sigs = new Map<string, string>();
const swapSig = (s: string): string => {
  const made = sigs.get(s) ?? encode(Uint8Array.from([...rand(`sig ${s}`), ...rand(`sig2 ${s}`)]));
  sigs.set(s, made);
  return made;
};
const isSig = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(s) && decode(s).length === 64;

/** Every string in `x` that is an address or a signature, swapped. Programs are kept: they're
 *  public, and the check-up reads them. */
function scrub(x: unknown, programs: Set<string>): unknown {
  if (typeof x === "string") {
    if (isSig(x)) return swapSig(x);
    if (isAddress(x) && !KEEP.has(x) && !programs.has(x) && !isSysvar(x)) return swap(x);
    return x;
  }
  if (Array.isArray(x)) return x.map((v) => scrub(v, programs));
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, scrub(v, programs)]));
  return x;
}

/** A transaction cut down to what the check-up reads. */
function trim(tx: Transaction) {
  const ix = (i: Instruction) => (i.parsed ? { program: i.program, programId: i.programId, parsed: i.parsed } : { programId: i.programId, accounts: i.accounts });
  return {
    slot: tx.slot,
    blockTime: tx.blockTime,
    version: tx.version,
    transaction: {
      signatures: tx.transaction.signatures.slice(0, 1),
      message: { accountKeys: tx.transaction.message.accountKeys.map((k) => (typeof k === "string" ? {} : { pubkey: k.pubkey, signer: k.signer, writable: k.writable })), instructions: tx.transaction.message.instructions.map(ix) },
    },
    meta: {
      err: tx.meta.err,
      preTokenBalances: tx.meta.preTokenBalances,
      postTokenBalances: tx.meta.postTokenBalances,
      innerInstructions: (tx.meta.innerInstructions || []).map((g) => ({ index: g.index, instructions: g.instructions.map(ix) })),
    },
  };
}

async function main() {
  const [name, wallet] = process.argv.slice(2);
  if (!name || !isAddress(wallet)) throw new Error("usage: make-fixtures.ts <name> <wallet> [--only-handovers]");
  const info = await fetchInfo(wallet);
  let read = await history(wallet);
  if (process.argv.includes("--only-handovers")) read = read.filter((t) => detect.handoversOf(t, wallet).length);
  const txs = read.map(trim);
  const accounts = await tokenAccounts(wallet);
  const programs = new Set<string>();
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === "object") {
      if ("programId" in x && typeof x.programId === "string") programs.add(x.programId);
      Object.values(x).forEach(walk);
    }
  };
  walk(txs);
  // Shift every time and slot by one amount, kept out of the file.
  const dt = 86400 * (30 + ((rand("dt")[0] ?? 0) % 200));
  const ds = Math.round(dt / 0.4);
  for (const t of txs) {
    t.blockTime -= dt;
    t.slot -= ds;
  }
  const out = scrub({ wallet, account: info, tokenAccounts: accounts, history: txs }, programs) as { wallet: string };
  if (!isAddress(out.wallet)) throw new Error("the made-up wallet isn't an address; run it again");
  const file = path.join(import.meta.dirname, "tests/fixtures", `${name}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(out) + "\n");
  console.log(`${file}: ${notAddresses} made-up strings aren't 32 bytes; ${txs.length} transactions, ${accounts.length} token accounts, ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
}

async function fetchInfo(wallet: string): Promise<Account | null> {
  const key = process.env.HELIUS_API_KEY;
  const r = await fetch(process.env.CHECKUP_RPC || `https://mainnet.helius-rpc.com/?api-key=${key}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [wallet, { encoding: "jsonParsed", commitment: "confirmed" }] }),
  });
  const j = (await r.json()) as { result: { value: Account | null }; error?: unknown };
  if (j.error) throw new Error("getAccountInfo failed");
  return j.result.value;
}

main().catch((e) => {
  console.error(String((e instanceof Error && e.message) || e).replace(/api-key=[^&\s"]+/gi, "api-key=***"));
  process.exit(1);
});
