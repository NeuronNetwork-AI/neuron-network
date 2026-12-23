// node --test apps/terminal/access/holders.test.cjs
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const { Keypair } = require("@solana/web3.js");
const { ed25519 } = require("@noble/curves/ed25519");
const { Holders, HolderError, NEURON_MINT, buildSignIn, parseSignIn, tokenBalance, tokenPrice } = require("./holders.cjs");

const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";
const sign = (kp, message) => Buffer.from(ed25519.sign(Buffer.from(message, "utf8"), kp.secretKey.slice(0, 32))).toString("base64");
const code = async (promise) => {
  try {
    await promise;
  } catch (e) {
    assert.ok(e instanceof HolderError, `expected a HolderError, got ${e}`);
    return e.code;
  }
  return null;
};

/** Holders over a made-up Solana: `held` is what each wallet holds, `asked` counts lookups. */
function gate(limits = {}) {
  const clock = { t: Date.parse("2026-12-18T12:00:00.000Z") };
  const solana = { held: new Map(), asked: 0, down: false };
  const holders = new Holders({
    chain: () => CHAIN,
    limits,
    now: () => clock.t,
    balance: async (wallet) => {
      solana.asked += 1;
      if (solana.down) throw new Error("no answer");
      return solana.held.get(wallet) || 0n;
    },
  });
  const signIn = (kp, client = "1.1.1.1", signer = kp) => {
    const message = holders.prepare({ wallet: kp.publicKey.toBase58() });
    return holders.signIn({ message, signature: sign(signer, message) }, client);
  };
  const holder = (amount = 1n) => {
    const kp = Keypair.generate();
    solana.held.set(kp.publicKey.toBase58(), amount);
    return kp;
  };
  return { holders, clock, solana, signIn, holder };
}

test("the sign-in message reads back as it was made, and nothing else does", () => {
  const wallet = Keypair.generate().publicKey.toBase58();
  const message = buildSignIn({ wallet, chain: CHAIN, time: "2026-12-18T12:00:00.000Z" });
  assert.deepStrictEqual(parseSignIn(message), { wallet, chain: CHAIN, time: "2026-12-18T12:00:00.000Z" });
  assert.ok(message.includes("moves no funds"));
  for (const other of [`${message}\n`, ` ${message}`, message.replace("holder", "Holder"), message.replace(wallet, "nobody"), `${message}\n\nTo: Lily`, "", null, 7, message.repeat(3)]) {
    assert.strictEqual(parseSignIn(other), null);
  }
});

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

  // Signed by another key, or a signature that isn't one.
  assert.strictEqual(await code(signIn(kp, "1.1.1.1", Keypair.generate())), "signature");
  const message = holders.prepare({ wallet });
  for (const signature of ["", "AAAA", null, sign(kp, `${message} `)]) assert.strictEqual(await code(holders.signIn({ message, signature })), "signature");

  // Not a message this makes, or one for another chain.
  assert.strictEqual(await code(holders.signIn({ message: "Let me in", signature: sign(kp, "Let me in") })), "message");
  assert.strictEqual(await code(holders.signIn()), "message");
  const elsewhere = buildSignIn({ wallet, chain: Keypair.generate().publicKey.toBase58(), time: new Date(clock.t).toISOString() });
  assert.strictEqual(await code(holders.signIn({ message: elsewhere, signature: sign(kp, elsewhere) })), "chain");

  // Too old, or from too far ahead.
  const signature = sign(kp, message);
  clock.t += 5 * 60_000 + 1;
  assert.strictEqual(await code(holders.signIn({ message, signature })), "stale");
  const ahead = buildSignIn({ wallet, chain: CHAIN, time: new Date(clock.t + 61_000).toISOString() });
  assert.strictEqual(await code(holders.signIn({ message: ahead, signature: sign(kp, ahead) })), "stale");

  // A sign-in is taken once.
  const fresh = holders.prepare({ wallet });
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

  // Inside ten minutes the last answer is used.
  clock.t += 9 * 60_000;
  assert.strictEqual(await holders.check(pass), wallet);
  assert.strictEqual(solana.asked, 1);

  // After that Solana is asked again: the tokens moved on, so the pass opens nothing.
  solana.held.set(wallet, 0n);
  clock.t += 2 * 60_000;
  assert.strictEqual(await code(holders.check(pass)), "none");
  assert.strictEqual(solana.asked, 2);

  // The same pass works again once the wallet holds some, at the next look.
  solana.held.set(wallet, 1n);
  clock.t += 10 * 60_000;
  assert.strictEqual(await holders.check(pass), wallet);

  // A day after it was given it has run out, whatever the wallet holds.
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

  // Nobody is let in on no answer.
  assert.strictEqual(await code(signIn(holder())), "lookup");

  // An answer that isn't an amount is no answer.
  solana.down = false;
  holders.balance = async () => "12";
  assert.strictEqual(await code(holders.check(pass)), "lookup");
  holders.balance = async () => -1n;
  assert.strictEqual(await code(holders.check(pass)), "lookup");

  // Back, and the pass works as before.
  holders.balance = async () => 3n;
  assert.strictEqual(await holders.check(pass), wallet);
});

test("lookups that got no answer are counted, and said at most once a minute", async () => {
  const said = [];
  const clock = { t: Date.parse("2026-12-18T12:00:00.000Z") };
  const holders = new Holders({ chain: () => CHAIN, now: () => clock.t, log: (m) => said.push(m), balance: async () => Promise.reject(new Error("Solana answered 429")) });
  const wallet = () => Keypair.generate().publicKey.toBase58();
  assert.strictEqual(await code(holders.holding(wallet(), 0)), "lookup");
  assert.strictEqual(await code(holders.holding(wallet(), 0)), "lookup");
  assert.deepStrictEqual([holders.info().asked, holders.info().failed], [2, 2]);
  assert.strictEqual(said.length, 1);
  assert.match(said[0], /Solana answered 429.*1 of 1 lookups/);
  clock.t += 60_000;
  assert.strictEqual(await code(holders.holding(wallet(), 0)), "lookup");
  assert.strictEqual(said.length, 2);
  // One that got an answer counts as asked only.
  holders.balance = async () => 0n;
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

  // Two checks of one wallet at the same moment ask Solana once.
  const kp = holder();
  const first = await signIn(kp, "9.9.9.9");
  clock.t += 11 * 60_000;
  await Promise.all([holders.check(first.pass), holders.check(first.pass)]);
  assert.strictEqual(solana.asked, 2);

  // A wallet has two passes here: a third replaces the oldest.
  clock.t += 1000;
  const second = await signIn(kp, "9.9.9.8");
  clock.t += 1000;
  const third = await signIn(kp, "9.9.9.7");
  assert.strictEqual(await code(holders.check(first.pass)), "pass");
  assert.ok(await holders.check(second.pass));
  assert.ok(await holders.check(third.pass));

  // Three sign-ins from one place in ten minutes, however they end.
  clock.t += 60_000;
  const from = "2.2.2.2";
  await signIn(holder(), from);
  assert.strictEqual(await code(signIn(Keypair.generate(), from)), "none");
  await signIn(holder(), from);
  assert.strictEqual(await code(signIn(holder(), from)), "rate");
  assert.ok((await signIn(holder(), "3.3.3.3")).pass);

  // Four lookups a minute for everyone together. A holder already known keeps their place.
  assert.strictEqual(await code(signIn(holder(), "4.4.4.4")), "busy");
  clock.t += 10 * 60_000 - 60_000;
  assert.ok(await holders.check(third.pass));
  clock.t += 61_000;
  assert.ok((await signIn(holder(), "4.4.4.4")).pass);
});

test("what has run out is dropped", async () => {
  const { holders, clock, signIn, holder } = gate();
  await signIn(holder());
  await signIn(holder());
  assert.strictEqual(holders.info().passes, 2);
  assert.strictEqual(holders.info().mint, NEURON_MINT);
  // A used sign-in is remembered for as long as its message would still be taken.
  assert.strictEqual(holders.seen.size, 2);
  clock.t += 5 * 60_000;
  holders.sweep();
  assert.strictEqual(holders.seen.size, 2);
  clock.t += 1;
  holders.sweep();
  assert.strictEqual(holders.seen.size, 0);
  assert.strictEqual(holders.info().passes, 2);
  clock.t += 24 * 3600_000;
  holders.sweep();
  assert.strictEqual(holders.info().passes, 0);
  assert.strictEqual(holders.balances.size, 0);
  assert.strictEqual(holders.byClient.size, 0);
});

// ---- the balance on Solana -------------------------------------------------------------------

/** A Solana RPC that answers getTokenAccountsByOwner with `accounts` ([{ mint, owner, amount }]). */
function rpc(accounts, { status = 200, error = null } = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    const value = accounts.map((a) => ({ pubkey: Keypair.generate().publicKey.toBase58(), account: { data: { parsed: { info: { mint: a.mint, owner: a.owner, tokenAmount: { amount: a.amount } } } } } }));
    return { ok: status === 200, status, json: async () => (error ? { error } : { result: { value } }) };
  };
  return { fetch, calls };
}

test("a wallet's balance is its token accounts for the mint, added up", async () => {
  const wallet = Keypair.generate().publicKey.toBase58();
  const two = rpc([
    { mint: NEURON_MINT, owner: wallet, amount: "1500000" },
    { mint: NEURON_MINT, owner: wallet, amount: "9007199254740993000" },
  ]);
  assert.strictEqual(await tokenBalance("https://rpc.example", wallet, NEURON_MINT, two), 9007199254742493000n);
  assert.deepStrictEqual(two.calls, [{ url: "https://rpc.example", body: { jsonrpc: "2.0", id: 1, method: "getTokenAccountsByOwner", params: [wallet, { mint: NEURON_MINT }, { encoding: "jsonParsed", commitment: "confirmed" }] } }]);

  assert.strictEqual(await tokenBalance("https://rpc.example", wallet, NEURON_MINT, rpc([])), 0n);
  assert.strictEqual(await tokenBalance("https://rpc.example", wallet, NEURON_MINT, rpc([{ mint: NEURON_MINT, owner: wallet, amount: "0" }])), 0n);
});

test("an answer that isn't about this wallet and this mint is refused", async () => {
  const wallet = Keypair.generate().publicKey.toBase58();
  const other = Keypair.generate().publicKey.toBase58();
  const fails = (r) => assert.rejects(tokenBalance("https://rpc.example", wallet, NEURON_MINT, r));
  await fails(rpc([{ mint: other, owner: wallet, amount: "5" }]));
  await fails(rpc([{ mint: NEURON_MINT, owner: other, amount: "5" }]));
  await fails(rpc([{ mint: NEURON_MINT, owner: wallet, amount: "-5" }]));
  await fails(rpc([{ mint: NEURON_MINT, owner: wallet, amount: 5 }]));
  await fails(rpc([], { status: 429 }));
  await fails(rpc([], { error: { code: -32602, message: "Invalid param" } }));
  await fails({ fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }) });
  await fails({ fetch: async () => { throw new Error("no route"); } });
});

/** Holders with a minimum in dollars over a made-up Solana and price: NEURON at $0.0001, 6 decimals. */
function pricedGate({ minUsd = 50, minFrom = null, locksFile = null } = {}) {
  const clock = { t: Date.parse("2026-12-21T14:00:00.000Z") };
  const solana = { held: new Map() };
  const market = { usd: 0.0001, asked: 0, down: false };
  const said = [];
  // A new start of the same service: what it keeps in `locksFile` is all it knows.
  const restart = () =>
    new Holders({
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
  const holder = (whole) => {
    const kp = Keypair.generate();
    solana.held.set(kp.publicKey.toBase58(), BigInt(whole) * 1_000_000n);
    return kp;
  };
  const signIn = (kp) => {
    const message = holders.prepare({ wallet: kp.publicKey.toBase58() });
    return holders.signIn({ message, signature: sign(kp, message) }, "1.1.1.1");
  };
  const refusal = async (promise) => {
    try {
      await promise;
    } catch (e) {
      return [e.code, e.message];
    }
    return null;
  };
  return { holders, restart, clock, solana, market, said, holder, signIn, refusal };
}

test("until the minimum starts any amount counts; from then on a wallet's NEURON has to be worth $50", async () => {
  const start = Date.parse("2026-12-21T14:00:00.000Z");
  const { holders, clock, market, holder, signIn, refusal } = pricedGate({ minFrom: start + 3600_000 });
  assert.deepStrictEqual(holders.rule(), { minUsd: 50, minFrom: "2026-12-21T15:00:00.000Z" });
  const crumb = holder(1); // $0.0001
  const whale = holder(600_000); // $60
  const early = await signIn(crumb);
  assert.strictEqual(early.minUsd, null);
  assert.strictEqual(await holders.check(early.pass), crumb.publicKey.toBase58());
  const rich = await signIn(whale);
  assert.strictEqual(market.asked, 0, "no price is needed while any amount counts");
  assert.strictEqual(holders.info().minUsd, null);

  clock.t = start + 3600_000;
  assert.strictEqual(holders.info().minUsd, 50);
  // A pass already in use meets the minimum from its next message on.
  assert.deepStrictEqual(await refusal(holders.check(early.pass)), ["none", "This wallet holds less than $0.01 of NEURON now. The model is open to wallets that hold at least $50 of it."]);
  assert.strictEqual(await holders.check(rich.pass), whale.publicKey.toBase58());
  assert.deepStrictEqual(await refusal(signIn(holder(400_000))), ["none", "This wallet holds about $40.00 of NEURON. The model is open to wallets that hold at least $50 of it."]);
  assert.deepStrictEqual(await refusal(signIn(Keypair.generate())), ["none", "This wallet doesn't hold any NEURON. The model is open to wallets that hold at least $50 of it."]);
  const late = await signIn(holder(500_000)); // exactly $50
  assert.strictEqual(late.minUsd, 50);
  assert.strictEqual(holders.info().usdPrice, 0.0001);

  // The price moves: the same tokens are worth less, and the holder that got in at $50 keeps them, so it stays in.
  market.usd = 0.00009;
  clock.t += 11 * 60_000;
  assert.strictEqual(await holders.check(late.pass), late.wallet);
});

test("a wallet that qualifies keeps passing after the price halves, for as long as it keeps the tokens", async () => {
  const { holders, clock, market, holder, signIn } = pricedGate();
  const kp = holder(500_000); // $50
  const wallet = kp.publicKey.toBase58();
  const { pass } = await signIn(kp);
  assert.strictEqual(holders.locks.get(wallet), 500_000_000_000n);

  for (let i = 0; i < 30; i += 1) {
    market.usd = 0.00005;
    clock.t += 11 * 60_000;
    await holders.reprice();
    assert.strictEqual(await holders.check(pass), wallet);
  }
  assert.strictEqual(holders.passing(wallet), true);
  assert.strictEqual(holders.locks.get(wallet), 500_000_000_000n, "the lock doesn't move while the wallet keeps qualifying");
});

test("a wallet that sells below its lock fails, its lock is dropped, and buying back in gives a new lock at that day's price", async () => {
  const { holders, clock, solana, market, holder, signIn, refusal } = pricedGate();
  const kp = holder(600_000); // $60
  const wallet = kp.publicKey.toBase58();
  const { pass } = await signIn(kp);
  assert.strictEqual(holders.locks.get(wallet), 500_000_000_000n);

  solana.held.set(wallet, 450_000_000_000n); // sold down to $45
  clock.t += 11 * 60_000;
  assert.deepStrictEqual(await refusal(holders.check(pass)), ["none", "This wallet holds about $45.00 of NEURON now. The model is open to wallets that hold at least $50 of it."]);
  assert.strictEqual(holders.locks.has(wallet), false);

  // A day later the price has doubled: the same $50 is half the tokens.
  market.usd = 0.0002;
  clock.t += 25 * 3600_000;
  assert.strictEqual((await signIn(kp)).wallet, wallet);
  assert.strictEqual(holders.locks.get(wallet), 250_000_000_000n);
});

test("a wallet qualifies on the mean price of the last day, so a short spike doesn't let it in", async () => {
  const { holders, clock, market, holder, signIn, refusal } = pricedGate();
  // A day at $0.0001, one price a minute.
  for (let i = 0; i < 24 * 60; i += 1) {
    await holders.reprice();
    clock.t += 60_000;
  }
  assert.strictEqual(holders.samples.length, 24 * 60);
  // Ten minutes at five times that.
  market.usd = 0.0005;
  for (let i = 0; i < 10; i += 1) {
    await holders.reprice();
    clock.t += 60_000;
  }
  const kp = holder(200_000); // $100 at the spike, about $26 at the day's mean
  assert.strictEqual((await refusal(signIn(kp)))[0], "none");
  assert.strictEqual(holders.locks.size, 0);
  assert.ok(holders.samples.length <= 24 * 60 + 1, "prices older than a day are dropped");

  // A wallet the mean does qualify is locked at the mean, not the spike.
  const whale = holder(1_000_000);
  await signIn(whale);
  const mean = holders.meanUsd();
  assert.ok(mean > 0.0001 && mean < 0.00013);
  assert.strictEqual(holders.locks.get(whale.publicKey.toBase58()), BigInt(Math.ceil((50 / mean) * 1e6)));
});

test("nothing is locked before the minimum starts", async () => {
  const start = Date.parse("2026-12-21T14:00:00.000Z");
  const { holders, clock, solana, holder, signIn } = pricedGate({ minFrom: start + 3600_000 });
  const kp = holder(600_000);
  const wallet = kp.publicKey.toBase58();
  const { pass } = await signIn(kp);
  assert.strictEqual(holders.locks.size, 0);

  // From the start it is judged at the price then, and locked.
  clock.t = start + 3600_000;
  solana.held.set(wallet, 500_000_000_000n);
  assert.strictEqual(await holders.check(pass), wallet);
  assert.strictEqual(holders.locks.get(wallet), 500_000_000_000n);
});

test("a lock and the day's prices survive a restart", async () => {
  const file = tempFile("holder-locks.json");
  const { holders, restart, clock, market, holder, signIn } = pricedGate({ locksFile: file });
  const kp = holder(500_000);
  const wallet = kp.publicKey.toBase58();
  await signIn(kp);
  clock.t += 60_000;
  await holders.reprice();

  market.usd = 0.00005;
  const again = restart();
  assert.strictEqual(again.locks.get(wallet), 500_000_000_000n);
  assert.strictEqual(again.samples.length, 2);
  // The price has halved since, and the wallet is judged by its lock alone.
  const message = again.prepare({ wallet });
  const { pass } = await again.signIn({ message, signature: sign(kp, message) }, "1.1.1.1");
  assert.strictEqual(await again.check(pass), wallet);
  assert.ok(!require("fs").existsSync(`${file}.next`));
});

test("a kept locks file that can't be read starts with no locks and says so", () => {
  const file = tempFile("holder-locks.json");
  require("fs").writeFileSync(file, "not json");
  const said = [];
  const holders = new Holders({ chain: () => CHAIN, balance: async () => 1n, minUsd: 50, price: async () => ({ usd: 1, decimals: 6 }), locksFile: file, log: (m) => said.push(m) });
  assert.strictEqual(holders.locks.size, 0);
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
  assert.match(said[0], /NEURON's price couldn't be asked \(no answer\); the one from 2 min ago stands/);

  clock.t += 60 * 60_000;
  assert.deepStrictEqual(await refusal(signIn(holder(1_000_000))), ["price", "NEURON's price couldn't be checked just now. Try again in a minute."]);
  // A wallet that holds none needs no price to be told so.
  assert.strictEqual((await refusal(signIn(Keypair.generate())))[0], "none");

  const fresh = pricedGate();
  fresh.market.down = true;
  assert.strictEqual((await fresh.refusal(fresh.signIn(fresh.holder(600_000))))[0], "price");
});

test("a minimum is dollars above zero and needs a price; without one any amount counts as before", () => {
  const balance = async () => 1n;
  assert.throws(() => new Holders({ chain: CHAIN, balance, minUsd: 50 }), /needs a price/);
  for (const minUsd of [0, -5, "50", Infinity]) assert.throws(() => new Holders({ chain: CHAIN, balance, minUsd, price: async () => ({}) }), /dollars above zero/);
  assert.throws(() => new Holders({ chain: CHAIN, balance, minUsd: 50, minFrom: "tomorrow", price: async () => ({}) }), /starts at a time/);
  const plain = new Holders({ chain: CHAIN, balance });
  assert.deepStrictEqual([plain.rule(), plain.minimum()], [{}, null]);
});

test("NEURON's price is read from Jupiter's answer for its mint, and nothing else is taken for one", async () => {
  const asked = [];
  const answer = (status, body) => async (url) => (asked.push(url), { ok: status === 200, status, json: async () => body });
  const good = { [NEURON_MINT]: { usdPrice: 0.0001286, decimals: 6, liquidity: 15643 } };
  assert.deepStrictEqual(await tokenPrice("https://lite-api.jup.ag/price/v3", NEURON_MINT, { fetch: answer(200, good) }), { usd: 0.0001286, decimals: 6 });
  assert.strictEqual(asked[0], `https://lite-api.jup.ag/price/v3?ids=${NEURON_MINT}`);
  for (const body of [{}, { other: good[NEURON_MINT] }, { [NEURON_MINT]: { usdPrice: 0, decimals: 6 } }, { [NEURON_MINT]: { usdPrice: "0.1", decimals: 6 } }, { [NEURON_MINT]: { usdPrice: 0.1 } }, null]) {
    await assert.rejects(tokenPrice("u", NEURON_MINT, { fetch: answer(200, body) }), /no price/);
  }
  await assert.rejects(tokenPrice("u", NEURON_MINT, { fetch: answer(500, {}) }), /answered 500/);
});

function keptGate(passesFile) {
  const clock = { t: Date.parse("2026-12-18T12:00:00.000Z") };
  const held = new Map();
  const start = () => new Holders({ chain: () => CHAIN, now: () => clock.t, balance: async (wallet) => held.get(wallet) || 0n, passesFile });
  const holder = () => {
    const kp = Keypair.generate();
    held.set(kp.publicKey.toBase58(), 1n);
    return kp;
  };
  const signIn = (holders, kp) => {
    const message = holders.prepare({ wallet: kp.publicKey.toBase58() });
    return holders.signIn({ message, signature: sign(kp, message) }, "1.1.1.1");
  };
  return { clock, start, holder, signIn };
}

const tempFile = (name) => require("path").join(require("fs").mkdtempSync(require("path").join(require("os").tmpdir(), "holders-")), name);

test("a pass given before a restart still stands after it, and the kept file doesn't hold the pass itself", async () => {
  const file = tempFile("holder-passes.json");
  const { start, holder, signIn } = keptGate(file);
  const kp = holder();
  const { pass } = await signIn(start(), kp);

  const restarted = start();
  assert.strictEqual(await restarted.check(pass), kp.publicKey.toBase58());
  assert.strictEqual(restarted.info().passes, 1);
  assert.ok(!require("fs").readFileSync(file, "utf8").includes(pass));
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
  require("fs").writeFileSync(file, "not json");
  const said = [];
  const holders = new Holders({ chain: () => CHAIN, balance: async () => 1n, passesFile: file, log: (m) => said.push(m) });
  assert.strictEqual(holders.info().passes, 0);
  assert.match(said.join("\n"), /couldn't be read/);
});
