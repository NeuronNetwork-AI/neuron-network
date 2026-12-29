import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { Holders } from "../index.ts";
import { CHAIN, DAY, MINUTE, START, scratch, signIn } from "./holders-bench.ts";
import type { HoldersOptions } from "../holders.ts";

const FIXTURES = path.join(import.meta.dirname, "fixtures");
const OLD: { seed: number; pass: string; wallet: string; at: number; firstSeenAt: number } = JSON.parse(fs.readFileSync(path.join(FIXTURES, "given.json"), "utf8"));
const NAMES = { passesFile: "holder-passes.json", locksFile: "holder-locks.json", seenFile: "wallets-seen.txt" };

function gateIn(dir: string, { usd = 0.5, amount = 5000n, at = START, ...options }: Partial<HoldersOptions> & { usd?: number; amount?: bigint; at?: number } = {}) {
  const clock = { t: at };
  const files = Object.fromEntries(Object.entries(NAMES).map(([option, name]) => [option, path.join(dir, name)]));
  const said: string[] = [];
  const holders = new Holders({ site: "https://neuronnetwork.dev", chain: CHAIN, now: () => clock.t, balance: async () => amount, minUsd: 50, price: async () => ({ usd, decimals: 2 }), testDay: { ms: DAY, minWhole: 1 }, decimals: 2, log: (m) => said.push(m), ...files, ...options });
  return { clock, holders, said };
}

function withOldFiles(t: TestContext): string {
  const dir = scratch(t);
  for (const name of Object.values(NAMES)) fs.copyFileSync(path.join(FIXTURES, name), path.join(dir, name));
  return dir;
}

test("a pass given by the server before it moved to TypeScript still opens the model", async (t) => {
  const { holders, said } = gateIn(withOldFiles(t), { at: OLD.at });

  assert.equal(await holders.check(OLD.pass), OLD.wallet);
  assert.deepEqual([holders.info().passes, said], [1, []]);
});

test("a wallet locked by the server before it moved keeps passing after the price falls, and another wallet with as much doesn't", async (t) => {
  const { holders } = gateIn(withOldFiles(t), { at: OLD.at + DAY + 1, usd: 0.0001 });
  const other = Keypair.generate().publicKey.toBase58();

  const [kept, turned] = [await holders.holding(OLD.wallet, 0), await holders.holding(other, 0)];

  assert.deepEqual([kept.ok, turned.ok], [true, false]);
});

test("a wallet's test day began when the server before the move first saw it", async (t) => {
  const { holders } = gateIn(withOldFiles(t), { at: OLD.firstSeenAt + DAY - 1 });
  const { holders: later } = gateIn(withOldFiles(t), { at: OLD.firstSeenAt + DAY });

  const [during, after] = [await holders.holding(OLD.wallet, 0), await later.holding(OLD.wallet, 0)];

  assert.deepEqual(["testDay" in during, "testDay" in after], [true, false]);
});

test("what is written is what the server before the move wrote, so it could be put back", async (t) => {
  const dir = scratch(t);
  const keypair = Keypair.fromSeed(new Uint8Array(32).fill(OLD.seed));
  const { clock, holders } = gateIn(dir, { usd: 1, at: OLD.firstSeenAt });
  await signIn(holders, keypair);
  clock.t = OLD.at;
  holders.sweep();

  const { pass, wallet, until } = await signIn(holders, keypair);

  const read = (from: string, name: string) => fs.readFileSync(path.join(from, name), "utf8");
  const hashed = (text: string) => crypto.createHash("sha256").update(text).digest("base64url");
  assert.equal(read(dir, NAMES.passesFile), JSON.stringify([[hashed(pass), { wallet, until }]]));
  assert.equal(read(dir, NAMES.passesFile).replace(hashed(pass), hashed(OLD.pass)), read(FIXTURES, NAMES.passesFile));
  assert.equal(read(dir, NAMES.locksFile), read(FIXTURES, NAMES.locksFile));
  assert.equal(read(dir, NAMES.seenFile), read(FIXTURES, NAMES.seenFile));
});

test("a day's prices are kept one for each time the price is due, not one for each time it is read", async (t) => {
  const dir = scratch(t);
  const { clock, holders } = gateIn(dir);
  await holders.reprice();
  clock.t += MINUTE - 1;
  await holders.reprice();
  clock.t += 1;
  await holders.reprice();

  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, NAMES.locksFile), "utf8")), { locks: [], samples: [[START, 0.5], [START + MINUTE, 0.5]] });
});

const DAMAGED: [keyof typeof NAMES, string, RegExp][] = [
  ["passesFile", "{", /^holders: the passes kept in \S+holder-passes\.json couldn't be read \(.+\); their wallets sign in again$/],
  ["passesFile", "null", /^holders: the passes kept in \S+holder-passes\.json couldn't be read \(.+\); their wallets sign in again$/],
  ["locksFile", "[]", /^holders: the locks kept in \S+holder-locks\.json couldn't be read \(kept\.locks is not iterable\); wallets qualify again$/],
  ["locksFile", '{"locks":[]}', /^holders: the locks kept in \S+holder-locks\.json couldn't be read \(kept\.samples is not iterable\); wallets qualify again$/],
];
for (const [option, text, line] of DAMAGED) {
  test(`a ${NAMES[option]} that holds ${text} lets nobody in, and one line says so`, (t) => {
    const dir = scratch(t);
    fs.writeFileSync(path.join(dir, NAMES[option]), text);

    const { holders, said } = gateIn(dir);

    assert.equal(holders.info().passes, 0);
    assert.equal(said.length, 1);
    assert.match(said[0] ?? "", line);
  });
}

test("a pass with no hash, however the file came to hold one, opens nothing", async (t) => {
  const dir = scratch(t);
  fs.writeFileSync(path.join(dir, NAMES.passesFile), JSON.stringify([["", { wallet: OLD.wallet, until: START + DAY }]]));
  const { holders } = gateIn(dir);

  for (const pass of ["", null, undefined, 5, "x".repeat(65)]) await assert.rejects(holders.check(pass), { code: "pass" });
});

test("a line that isn't a wallet and a time is passed over, and the last line for a wallet stands", async (t) => {
  const dir = scratch(t);
  fs.writeFileSync(path.join(dir, NAMES.seenFile), `${OLD.wallet} ${START - DAY}\nnobody at-all\n\n${OLD.wallet} ${START - 1}\n`);

  const { holders } = gateIn(dir);

  const [seen, nobody] = [await holders.holding(OLD.wallet, 0), await holders.holding("nobody", 0)];

  assert.deepEqual(["testDay" in seen, "testDay" in nobody], [true, false]);
});

test("a wallet still gets in when the time it first signed in can't be written down, and the log says so", async (t) => {
  const { holders, said } = gateIn(path.join(scratch(t), "gone"));

  assert.equal(typeof (await signIn(holders)).pass, "string");
  assert.match(said[0] ?? "", /^holders: couldn't keep when a wallet first signed in \(ENOENT.+\)$/);
});
