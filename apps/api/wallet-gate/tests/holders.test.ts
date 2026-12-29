import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { Holders, HolderError, NEURON_MINT } from "../index.ts";
import { anyBalance } from "./holders-bench.ts";
import type { KeptLocks } from "./holders-bench.ts";
import type { Limits } from "../limits.ts";

const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";
const sign = (kp: Keypair, message: string) => Buffer.from(ed25519.sign(Buffer.from(message, "utf8"), kp.secretKey.slice(0, 32))).toString("base64");
const code = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (e) {
    assert.ok(e instanceof HolderError, `expected a HolderError, got ${e}`);
    return e.code;
  }
  return null;
};

function gate(limits: Partial<Limits> = {}) {
  const clock = { t: Date.parse("2026-12-18T12:00:00.000Z") };
  const solana: { held: Map<string, bigint>; asked: number; down: boolean; says?: unknown } = { held: new Map(), asked: 0, down: false };
  const holders = new Holders({
    site: "https://neuronnetwork.dev",
    chain: () => CHAIN,
    limits,
    now: () => clock.t,
    balance: anyBalance(async (wallet) => {
      solana.asked += 1;
      if (solana.down) throw new Error("no answer");
      return "says" in solana ? solana.says : solana.held.get(wallet) || 0n;
    }),
  });
  const signIn = (kp: Keypair, client = "1.1.1.1", signer = kp) => {
    const message = holders.prepare({ wallet: kp.publicKey.toBase58() }).sign;
    return holders.signIn({ message, signature: sign(signer, message) }, client);
  };
  const holder = (amount = 1n) => {
    const kp = Keypair.generate();
    solana.held.set(kp.publicKey.toBase58(), amount);
    return kp;
  };
  return { holders, clock, solana, signIn, holder };
}

test("a wallet holding any amount gets a pass, and one holding none doesn't", async () => {
  const { holders, solana, signIn, holder } = gate();
  const crumb = holder(1n);
  const got = await signIn(crumb);
  assert.strictEqual(got.wallet, crumb.publicKey.toBase58());
  assert.strictEqual(got.until, Date.parse("2026-12-19T12:00:00.000Z"));
  assert.strictEqual(await holders.check(got.pass), crumb.publicKey.toBase58());

  const empty = Keypair.generate();
  assert.strictEqual(await code(signIn(empty)), "none");
  assert.strictEqual(holders.info().passes, 1);
  assert.strictEqual(solana.asked, 2);
});

test("only the wallet's own signature of this chain's fresh message signs it in", async () => {
  const { holders, clock, signIn, holder } = gate();
  const kp = holder();
  const wallet = kp.publicKey.toBase58();

  assert.strictEqual(await code(signIn(kp, "1.1.1.1", Keypair.generate())), "signature");
  const message = holders.prepare({ wallet }).sign;
  for (const signature of ["", "AAAA", null, sign(kp, `${message} `)]) assert.strictEqual(await code(holders.signIn({ message, signature })), "signature");

  assert.strictEqual(await code(holders.signIn({ message: "Let me in", signature: sign(kp, "Let me in") })), "message");
  assert.strictEqual(await code(holders.signIn()), "message");
  const elsewhere = message.replace(CHAIN, Keypair.generate().publicKey.toBase58());
  assert.strictEqual(await code(holders.signIn({ message: elsewhere, signature: sign(kp, elsewhere) })), "chain");

  const signature = sign(kp, message);
  clock.t += 5 * 60_000 + 1;
  assert.strictEqual(await code(holders.signIn({ message, signature })), "stale");

  const fresh = holders.prepare({ wallet }).sign;
  const once = { message: fresh, signature: sign(kp, fresh) };
  assert.ok((await holders.signIn(once)).pass);
  assert.strictEqual(await code(holders.signIn(once)), "again");

  assert.throws(() => holders.prepare({ wallet: "not a wallet" }), (e) => e instanceof HolderError && e.code === "wallet");
  assert.throws(() => holders.prepare(), (e) => e instanceof HolderError && e.code === "wallet");
});

test("a pass stands for a day, and only while the wallet still holds", async () => {
  const { holders, clock, solana, signIn, holder } = gate();
  const kp = holder(5n);
  const wallet = kp.publicKey.toBase58();
  const { pass } = await signIn(kp);
  assert.strictEqual(solana.asked, 1);

  clock.t += 9 * 60_000;
  assert.strictEqual(await holders.check(pass), wallet);
  assert.strictEqual(solana.asked, 1);

  solana.held.set(wallet, 0n);
  clock.t += 2 * 60_000;
  assert.strictEqual(await code(holders.check(pass)), "none");
  assert.strictEqual(solana.asked, 2);

  solana.held.set(wallet, 1n);
  clock.t += 10 * 60_000;
  assert.strictEqual(await holders.check(pass), wallet);

  clock.t = Date.parse("2026-12-19T12:00:00.000Z");
  assert.strictEqual(await code(holders.check(pass)), "pass");
  assert.strictEqual(holders.info().passes, 0);

  for (const not of ["", "x".repeat(32), "y".repeat(100), null, undefined, 5, {}]) assert.strictEqual(await code(holders.check(not)), "pass");
});

test("while Solana can't be asked, a holder's last answer stands for an hour and nobody new gets in", async () => {
  const { holders, clock, solana, signIn, holder } = gate();
  const kp = holder();
  const wallet = kp.publicKey.toBase58();
  const { pass } = await signIn(kp);

  solana.down = true;
  clock.t += 11 * 60_000;
  assert.strictEqual(await holders.check(pass), wallet);
  clock.t += 58 * 60_000;
  assert.strictEqual(await holders.check(pass), wallet);
  clock.t += 2 * 60_000;
  assert.strictEqual(await code(holders.check(pass)), "lookup");

  assert.strictEqual(await code(signIn(holder())), "lookup");

  solana.down = false;
  solana.says = "12";
  assert.strictEqual(await code(holders.check(pass)), "lookup");
  solana.says = -1n;
  assert.strictEqual(await code(holders.check(pass)), "lookup");

  solana.says = 3n;
  assert.strictEqual(await holders.check(pass), wallet);
});

test("lookups that got no answer are counted, and said at most once a minute", async () => {
  const said: string[] = [];
  const clock = { t: Date.parse("2026-12-18T12:00:00.000Z") };
  let answer: () => Promise<bigint> = async () => Promise.reject(new Error("Solana answered 429"));
  const holders = new Holders({ site: "https://neuronnetwork.dev", chain: () => CHAIN, now: () => clock.t, log: (m) => said.push(m), balance: () => answer() });
  const wallet = () => Keypair.generate().publicKey.toBase58();
  assert.strictEqual(await code(holders.holding(wallet(), 0)), "lookup");
  assert.strictEqual(await code(holders.holding(wallet(), 0)), "lookup");
  assert.deepStrictEqual([holders.info().asked, holders.info().failed], [2, 2]);
  assert.strictEqual(said.length, 1);
  assert.match(said[0] ?? "", /Solana answered 429.*1 of 1 lookups/);
  clock.t += 60_000;
  assert.strictEqual(await code(holders.holding(wallet(), 0)), "lookup");
  assert.strictEqual(said.length, 2);
  answer = async () => 0n;
  assert.strictEqual((await holders.holding(wallet(), 0)).ok, false);
  assert.deepStrictEqual([holders.info().asked, holders.info().failed], [4, 3]);
});

test("a wallet found empty is asked about again twenty seconds later, for one that has just received some", async () => {
  const { clock, solana, signIn } = gate();
  const kp = Keypair.generate();
  assert.strictEqual(await code(signIn(kp)), "none");
  solana.held.set(kp.publicKey.toBase58(), 1n);
  clock.t += 5_000;
  assert.strictEqual(await code(signIn(kp)), "none");
  assert.strictEqual(solana.asked, 1);
  clock.t += 16_000;
  assert.ok((await signIn(kp)).pass);
  assert.strictEqual(solana.asked, 2);
});

test("lookups under way are shared, and sign-ins and lookups have limits", async () => {
  const { holders, clock, solana, signIn, holder } = gate({ clientPer10Min: 3, lookupsPerMin: 4, perWallet: 2 });

  const kp = holder();
  const first = await signIn(kp, "9.9.9.9");
  clock.t += 11 * 60_000;
  await Promise.all([holders.check(first.pass), holders.check(first.pass)]);
  assert.strictEqual(solana.asked, 2);

  clock.t += 1000;
  const second = await signIn(kp, "9.9.9.8");
  clock.t += 1000;
  const third = await signIn(kp, "9.9.9.7");
  assert.strictEqual(await code(holders.check(first.pass)), "pass");
  assert.ok(await holders.check(second.pass));
  assert.ok(await holders.check(third.pass));

  clock.t += 60_000;
  const from = "2.2.2.2";
  await signIn(holder(), from);
  assert.strictEqual(await code(signIn(Keypair.generate(), from)), "none");
  await signIn(holder(), from);
  assert.strictEqual(await code(signIn(holder(), from)), "rate");
  assert.ok((await signIn(holder(), "3.3.3.3")).pass);

  assert.strictEqual(await code(signIn(holder(), "4.4.4.4")), "busy");
  clock.t += 10 * 60_000 - 60_000;
  assert.ok(await holders.check(third.pass));
  clock.t += 61_000;
  assert.ok((await signIn(holder(), "4.4.4.4")).pass);
});

test("a pass that has run out is dropped, and one that has not is kept", async () => {
  const { holders, clock, signIn, holder } = gate();
  await signIn(holder());
  await signIn(holder());
  assert.strictEqual(holders.info().passes, 2);
  assert.strictEqual(holders.info().mint, NEURON_MINT);
  clock.t += 5 * 60_000;
  holders.sweep();
  assert.strictEqual(holders.info().passes, 2);
  clock.t += 24 * 3600_000;
  holders.sweep();
  assert.strictEqual(holders.info().passes, 0);
});

function pricedGate({ minUsd = 50, minFrom = null, locksFile = tempFile("holder-locks.json") }: { minUsd?: number; minFrom?: number | null; locksFile?: string } = {}) {
  const kept = (): KeptLocks => (fs.existsSync(locksFile) ? JSON.parse(fs.readFileSync(locksFile, "utf8")) : { locks: [], samples: [] });
  const lockOf = (wallet: string) => new Map(kept().locks).get(wallet);
  const clock = { t: Date.parse("2026-12-21T14:00:00.000Z") };
  const solana = { held: new Map<string, bigint>() };
  const market = { usd: 0.0001, asked: 0, down: false };
  const said: string[] = [];
  const restart = () =>
    new Holders({
      site: "https://neuronnetwork.dev",
      chain: () => CHAIN,
      now: () => clock.t,
      minUsd,
      minFrom,
      locksFile,
      balance: async (wallet) => solana.held.get(wallet) || 0n,
      price: async () => {
        market.asked += 1;
        if (market.down) throw new Error("no answer");
        return { usd: market.usd, decimals: 6 };
      },
      log: (m) => said.push(m),
    });
  const holders = restart();
  const holder = (whole: number) => {
    const kp = Keypair.generate();
    solana.held.set(kp.publicKey.toBase58(), BigInt(whole) * 1_000_000n);
    return kp;
  };
  const signIn = (kp: Keypair) => {
    const message = holders.prepare({ wallet: kp.publicKey.toBase58() }).sign;
    return holders.signIn({ message, signature: sign(kp, message) }, "1.1.1.1");
  };
  const refusal = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (e) {
      assert.ok(e instanceof HolderError, `${e}`);
      return [e.code, e.message];
    }
    return null;
  };
  return { holders, restart, kept, lockOf, clock, solana, market, said, holder, signIn, refusal };
}

test("until the minimum starts any amount counts; from then on a wallet's NEURON has to be worth $50", async () => {
  const start = Date.parse("2026-12-21T14:00:00.000Z");
  const { holders, clock, market, holder, signIn, refusal } = pricedGate({ minFrom: start + 3600_000 });
  assert.deepStrictEqual(holders.rule(), { minUsd: 50, minFrom: "2026-12-21T15:00:00.000Z" });
  const crumb = holder(1);
  const whale = holder(600_000);
  const early = await signIn(crumb);
  assert.strictEqual(early.minUsd, null);
  assert.strictEqual(await holders.check(early.pass), crumb.publicKey.toBase58());
  const rich = await signIn(whale);
  assert.strictEqual(market.asked, 0, "no price is needed while any amount counts");
  assert.strictEqual(holders.info().minUsd, null);

  clock.t = start + 3600_000;
  assert.strictEqual(holders.info().minUsd, 50);
  assert.deepStrictEqual(await refusal(holders.check(early.pass)), ["none", "This wallet holds less than $0.01 of NEURON now. The model is open to wallets that hold at least $50 of it."]);
  assert.strictEqual(await holders.check(rich.pass), whale.publicKey.toBase58());
  assert.deepStrictEqual(await refusal(signIn(holder(400_000))), ["none", "This wallet holds about $40.00 of NEURON. The model is open to wallets that hold at least $50 of it."]);
  assert.deepStrictEqual(await refusal(signIn(Keypair.generate())), ["none", "This wallet doesn't hold any NEURON. The model is open to wallets that hold at least $50 of it."]);
  const late = await signIn(holder(500_000));
  assert.strictEqual(late.minUsd, 50);
  assert.strictEqual(holders.info().usdPrice, 0.0001);

  market.usd = 0.00009;
  clock.t += 11 * 60_000;
  assert.strictEqual(await holders.check(late.pass), late.wallet);
});

test("a wallet that qualifies keeps passing after the price halves, for as long as it keeps the tokens", async () => {
  const { holders, lockOf, clock, market, holder, signIn } = pricedGate();
  const kp = holder(500_000);
  const wallet = kp.publicKey.toBase58();
  const { pass } = await signIn(kp);
  assert.strictEqual(lockOf(wallet), "500000000000");

  for (let i = 0; i < 30; i += 1) {
    market.usd = 0.00005;
    clock.t += 11 * 60_000;
    await holders.reprice();
    assert.strictEqual(await holders.check(pass), wallet);
  }
  assert.strictEqual(holders.passing(wallet), true);
  assert.strictEqual(lockOf(wallet), "500000000000", "the lock doesn't move while the wallet keeps qualifying");
});

test("a wallet that sells below its lock fails, its lock is dropped, and buying back in gives a new lock at that day's price", async () => {
  const { holders, lockOf, clock, solana, market, holder, signIn, refusal } = pricedGate();
  const kp = holder(600_000);
  const wallet = kp.publicKey.toBase58();
  const { pass } = await signIn(kp);
  assert.strictEqual(lockOf(wallet), "500000000000");

  solana.held.set(wallet, 450_000_000_000n);
  clock.t += 11 * 60_000;
  assert.deepStrictEqual(await refusal(holders.check(pass)), ["none", "This wallet holds about $45.00 of NEURON now. The model is open to wallets that hold at least $50 of it."]);
  assert.strictEqual(lockOf(wallet), undefined);

  market.usd = 0.0002;
  clock.t += 25 * 3600_000;
  assert.strictEqual((await signIn(kp)).wallet, wallet);
  assert.strictEqual(lockOf(wallet), "250000000000");
});

test("a wallet qualifies on the mean price of the last day, so a short spike doesn't let it in", async () => {
  const { holders, kept, lockOf, clock, market, holder, signIn, refusal } = pricedGate();
  for (let i = 0; i < 24 * 60; i += 1) {
    await holders.reprice();
    clock.t += 60_000;
  }
  assert.strictEqual(kept().samples.length, 24 * 60);
  market.usd = 0.0005;
  for (let i = 0; i < 10; i += 1) {
    await holders.reprice();
    clock.t += 60_000;
  }
  const kp = holder(200_000);
  assert.strictEqual((await refusal(signIn(kp)))?.[0], "none");
  assert.deepStrictEqual(kept().locks, []);
  assert.ok(kept().samples.length <= 24 * 60 + 1, "prices older than a day are dropped");

  const whale = holder(1_000_000);
  await signIn(whale);
  const neuron = Number(lockOf(whale.publicKey.toBase58())) / 1e6;
  assert.ok(neuron > 50 / 0.00013 && neuron < 50 / 0.0001);
});

test("nothing is locked before the minimum starts", async () => {
  const start = Date.parse("2026-12-21T14:00:00.000Z");
  const { holders, lockOf, clock, solana, holder, signIn } = pricedGate({ minFrom: start + 3600_000 });
  const kp = holder(600_000);
  const wallet = kp.publicKey.toBase58();
  const { pass } = await signIn(kp);
  assert.strictEqual(lockOf(wallet), undefined);

  clock.t = start + 3600_000;
  solana.held.set(wallet, 500_000_000_000n);
  assert.strictEqual(await holders.check(pass), wallet);
  assert.strictEqual(lockOf(wallet), "500000000000");
});

test("a lock and the day's prices survive a restart", async () => {
  const file = tempFile("holder-locks.json");
  const { holders, restart, kept, lockOf, clock, market, holder, signIn } = pricedGate({ locksFile: file });
  const kp = holder(500_000);
  const wallet = kp.publicKey.toBase58();
  await signIn(kp);
  clock.t += 60_000;
  await holders.reprice();

  market.usd = 0.00005;
  const again = restart();
  assert.strictEqual(lockOf(wallet), "500000000000");
  assert.strictEqual(kept().samples.length, 2);
  const message = again.prepare({ wallet }).sign;
  const { pass } = await again.signIn({ message, signature: sign(kp, message) }, "1.1.1.1");
  assert.strictEqual(await again.check(pass), wallet);
  assert.ok(!fs.existsSync(`${file}.next`));
});

test("a kept locks file that can't be read starts with no locks and says so", async () => {
  const file = tempFile("holder-locks.json");
  fs.writeFileSync(file, "not json");
  const said: string[] = [];
  const holders = new Holders({ site: "https://neuronnetwork.dev", chain: () => CHAIN, balance: async () => 1n, minUsd: 50, price: async () => ({ usd: 1, decimals: 6 }), locksFile: file, log: (m) => said.push(m) });
  assert.strictEqual((await holders.holding(Keypair.generate().publicKey.toBase58(), 0)).ok, false);
  assert.match(said.join("\n"), /locks kept .* couldn't be read/);
});

test("the price is asked at most once a minute; while it can't be, the last one stands for an hour, and with none nobody is let in", async () => {
  const { holders, clock, market, said, holder, signIn, refusal } = pricedGate();
  const kp = holder(600_000);
  await signIn(kp);
  await signIn(holder(700_000));
  assert.strictEqual(market.asked, 1);

  market.down = true;
  clock.t += 2 * 60_000;
  await signIn(holder(800_000));
  await signIn(holder(900_000));
  assert.strictEqual(said.length, 1);
  assert.match(said[0] ?? "", /NEURON's price couldn't be asked \(no answer\); the one from 2 min ago stands/);

  clock.t += 60 * 60_000;
  assert.deepStrictEqual(await refusal(signIn(holder(1_000_000))), ["price", "NEURON's price couldn't be checked just now. Try again in a minute."]);
  assert.strictEqual((await refusal(signIn(Keypair.generate())))?.[0], "none");

  const fresh = pricedGate();
  fresh.market.down = true;
  assert.strictEqual((await fresh.refusal(fresh.signIn(fresh.holder(600_000))))?.[0], "price");
});

test("a minimum is dollars above zero and needs a price; without one any amount counts as before", () => {
  const balance = async () => 1n;
  const withRule = (rule: object) => new Holders({ site: "https://neuronnetwork.dev", chain: CHAIN, balance, ...rule });
  assert.throws(() => withRule({ minUsd: 50 }), /needs a price/);
  for (const minUsd of [0, -5, "50", Infinity]) assert.throws(() => withRule({ minUsd, price: async () => ({}) }), /dollars above zero/);
  assert.throws(() => withRule({ minUsd: 50, minFrom: "tomorrow", price: async () => ({}) }), /starts at a time/);
  const plain = new Holders({ site: "https://neuronnetwork.dev", chain: CHAIN, balance });
  assert.deepStrictEqual([plain.rule(), plain.info().minUsd], [{}, null]);
});

function keptGate(passesFile: string) {
  const clock = { t: Date.parse("2026-12-18T12:00:00.000Z") };
  const held = new Map<string, bigint>();
  const start = () => new Holders({ site: "https://neuronnetwork.dev", chain: () => CHAIN, now: () => clock.t, balance: async (wallet) => held.get(wallet) || 0n, passesFile });
  const holder = () => {
    const kp = Keypair.generate();
    held.set(kp.publicKey.toBase58(), 1n);
    return kp;
  };
  const signIn = (holders: Holders, kp: Keypair) => {
    const message = holders.prepare({ wallet: kp.publicKey.toBase58() }).sign;
    return holders.signIn({ message, signature: sign(kp, message) }, "1.1.1.1");
  };
  return { clock, start, holder, signIn };
}

const tempFile = (name: string) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "holders-")), name);

test("a pass given before a restart still stands after it, and the kept file doesn't hold the pass itself", async () => {
  const file = tempFile("holder-passes.json");
  const { start, holder, signIn } = keptGate(file);
  const kp = holder();
  const { pass } = await signIn(start(), kp);

  const restarted = start();
  assert.strictEqual(await restarted.check(pass), kp.publicKey.toBase58());
  assert.strictEqual(restarted.info().passes, 1);
  assert.ok(!fs.readFileSync(file, "utf8").includes(pass));
});

test("a pass that ran out, or one kept by another file, doesn't stand after a restart", async () => {
  const file = tempFile("holder-passes.json");
  const { clock, start, holder, signIn } = keptGate(file);
  const { pass } = await signIn(start(), holder());

  clock.t += 25 * 3600_000;
  const later = start();
  assert.strictEqual(later.info().passes, 0);
  assert.strictEqual(await code(later.check(pass)), "pass");

  const elsewhere = keptGate(tempFile("holder-passes.json"));
  assert.strictEqual(await code(elsewhere.start().check(pass)), "pass");
});

test("a kept file that can't be read starts with no passes and says so", async () => {
  const file = tempFile("holder-passes.json");
  fs.writeFileSync(file, "not json");
  const said: string[] = [];
  const holders = new Holders({ site: "https://neuronnetwork.dev", chain: () => CHAIN, balance: async () => 1n, passesFile: file, log: (m) => said.push(m) });
  assert.strictEqual(holders.info().passes, 0);
  assert.match(said.join("\n"), /couldn't be read/);
});
