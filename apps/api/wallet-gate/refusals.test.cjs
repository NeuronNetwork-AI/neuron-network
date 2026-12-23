"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Keypair } = require("@solana/web3.js");
const { Holders, HolderError } = require("./index.ts");
const { CHAIN, DAY, MINUTE, START, newWallet, setup, signIn, signatureOf } = require("./holders-bench.ts");

async function refusal(answer) {
  try {
    await answer();
  } catch (e) {
    assert.ok(e instanceof HolderError, `${e}`);
    return [e.code, e.status, e.message, e.retryIn];
  }
  return assert.fail("let in");
}

function gate(options = {}) {
  const clock = { t: START };
  const world = { amount: 5n };
  const holders = new Holders({ chain: () => CHAIN, now: () => clock.t, balance: async () => world.amount, ...options });
  return { clock, world, holders };
}

const priced = (usd, minUsd = 50) => ({ minUsd, price: async () => ({ usd, decimals: 2 }) });
const LOOKUP = ["lookup", 503, "Solana couldn't be asked about the wallet just now. Try again in a minute.", 60];
const PRICE = ["price", 503, "NEURON's price couldn't be checked just now. Try again in a minute.", 60];
const PASS = ["pass", 401, "Sign in with your wallet again to use this model.", undefined];

test("each thing wrong with a sign-in is refused in its own words", async () => {
  const { clock, holders } = gate();
  const keypair = Keypair.generate();
  const message = holders.prepare({ wallet: keypair.publicKey.toBase58() });
  const post = (text, signer = keypair) => () => holders.signIn({ message: text, signature: signatureOf(signer, text) });
  const at = (ms) => message.replace(/^Time: .*$/m, `Time: ${new Date(clock.t + ms).toISOString()}`);
  await holders.signIn({ message, signature: signatureOf(keypair, message) });

  assert.deepEqual(await refusal(async () => holders.prepare({ wallet: "me" })), ["wallet", 400, "That isn't a Solana wallet address.", undefined]);
  assert.deepEqual(await refusal(post("Let me in")), ["message", 400, "That isn't a sign-in this page made. Try again.", undefined]);
  assert.deepEqual(await refusal(post(message.replace(CHAIN, newWallet()))), ["chain", 400, "That sign-in was made for another chain. Try again.", undefined]);
  assert.deepEqual(await refusal(post(at(-5 * MINUTE - 1))), ["stale", 400, "That took too long to sign. Try again.", undefined]);
  assert.deepEqual(await refusal(post(at(MINUTE + 1))), ["stale", 400, "That took too long to sign. Try again.", undefined]);
  assert.deepEqual(await refusal(post(message, Keypair.generate())), ["signature", 400, "The signature doesn't match the wallet.", undefined]);
  assert.deepEqual(await refusal(post(message)), ["again", 400, "That sign-in was already used. Sign in again.", undefined]);
});

test("a message signed exactly five minutes ago, or exactly a minute ahead, is still taken", async () => {
  const { clock, holders } = gate();
  for (const ms of [-5 * MINUTE, MINUTE]) {
    const keypair = Keypair.generate();
    const message = holders.prepare({ wallet: keypair.publicKey.toBase58() }).replace(/^Time: .*$/m, `Time: ${new Date(clock.t + ms).toISOString()}`);

    const { wallet } = await holders.signIn({ message, signature: signatureOf(keypair, message) });

    assert.equal(wallet, keypair.publicKey.toBase58());
  }
});

test("too many sign-ins from one address, and too many lookups, each say how long to wait", async () => {
  const { holders } = gate();
  for (let i = 0; i < 10; i += 1) await signIn(holders);

  assert.deepEqual(await refusal(() => signIn(holders)), ["rate", 429, "That's a lot of sign-ins from one place. Try again in a few minutes.", 300]);

  for (let i = 10; i < 120; i += 1) await holders.holding(newWallet(), 0);
  assert.deepEqual(await refusal(() => signIn(holders, Keypair.generate(), "2.2.2.2")), ["busy", 503, "A lot of wallets are being checked right now. Try again in a minute.", 60]);
});

test("ten minutes after a sign-in its place is free again, and not a moment earlier", async () => {
  const { clock, holders } = gate();
  for (let i = 0; i < 10; i += 1) await signIn(holders);

  clock.t += 10 * MINUTE - 1;
  assert.equal((await refusal(() => signIn(holders)))[0], "rate");
  clock.t += 1;

  assert.equal(typeof (await signIn(holders)).pass, "string");
});

test("a pass nobody was given, or one that ran out, asks for a new sign-in", async () => {
  const { clock, holders } = gate();
  const { pass } = await signIn(holders);

  assert.deepEqual(await refusal(() => holders.check("made up")), PASS);
  clock.t += DAY;
  assert.deepEqual(await refusal(() => holders.check(pass)), PASS);
});

test("where any amount counts, an empty wallet is told so, at sign-in and while its pass is in use", async () => {
  const { clock, world, holders } = gate();
  const { pass } = await signIn(holders);
  world.amount = 0n;
  clock.t += 11 * MINUTE;

  assert.deepEqual(await refusal(() => signIn(holders)), ["none", 403, "This wallet doesn't hold any NEURON. The model is open to wallets that do.", undefined]);
  assert.deepEqual(await refusal(() => holders.check(pass)), ["none", 403, "This wallet doesn't hold any NEURON right now. The model is open to wallets that do.", undefined]);
});

for (const [what, amount, usd, minUsd, words] of [
  ["nothing", 0n, 1, 50, "doesn't hold any NEURON. The model is open to wallets that hold at least $50 of it."],
  ["under a cent", 1n, 0.5, 50, "holds less than $0.01 of NEURON. The model is open to wallets that hold at least $50 of it."],
  ["one cent", 1n, 1, 50, "holds about $0.01 of NEURON. The model is open to wallets that hold at least $50 of it."],
  ["a cent too little", 1249n, 1, 12.5, "holds about $12.49 of NEURON. The model is open to wallets that hold at least $12.50 of it."],
]) {
  test(`a wallet holding ${what} is told its worth and the minimum`, async () => {
    const { world, holders } = gate(priced(usd, minUsd));
    world.amount = amount;

    assert.deepEqual(await refusal(() => signIn(holders)), ["none", 403, `This wallet ${words}`, undefined]);
  });
}

for (const [what, amount, minWhole, words] of [
  ["nothing", 0n, 1, "doesn't hold any NEURON. During its test day the model is open to wallets that hold at least 1 NEURON."],
  ["a millionth", 1n, 1, "holds 0.000001 NEURON. During its test day the model is open to wallets that hold at least 1 NEURON."],
  ["twenty of thirty", 20_000_000n, 30, "holds 20 NEURON. During its test day the model is open to wallets that hold at least 30 NEURON."],
  ["1.25 of 2.5", 1_250_000n, 2.5, "holds 1.25 NEURON. During its test day the model is open to wallets that hold at least 2.5 NEURON."],
]) {
  test(`on its test day a wallet holding ${what} is told the tokens it needs`, async () => {
    const { world, holders } = gate({ ...priced(1), testDay: { ms: DAY, minWhole } });
    world.amount = amount;

    assert.deepEqual(await refusal(() => signIn(holders)), ["none", 403, `This wallet ${words}`, undefined]);
  });
}

test("a wallet that empties on its test day is told it holds none right now", async () => {
  const { clock, world, holders } = gate({ ...priced(1), testDay: { ms: DAY, minWhole: 1 } });
  world.amount = 1_000_000n;
  const { pass } = await signIn(holders);
  world.amount = 0n;
  clock.t += 11 * MINUTE;

  assert.equal((await refusal(() => holders.check(pass)))[2], "This wallet doesn't hold any NEURON right now. During its test day the model is open to wallets that hold at least 1 NEURON.");
});

test("a wallet whose balance never answered is turned away, whatever went wrong", async () => {
  const wrong = [async () => Promise.reject(new Error("down")), () => { throw new Error("broken"); }, async () => "5", async () => 5, async () => null, async () => undefined, async () => -1n, async () => ({ amount: "5" }), async () => ({ amount: -1n, slot: 9 })];

  for (const balance of wrong) assert.deepEqual(await refusal(() => signIn(gate({ balance }).holders)), LOOKUP);
});

test("a wallet is turned away while neither provider can be reached and it was never read", async () => {
  const { holders } = gate();
  holders.setUnknown(true);

  assert.deepEqual(await refusal(() => signIn(holders)), LOOKUP);
});

test("a wallet with plenty is turned away when no price was ever read, whatever the price service said", async () => {
  const wrong = [async () => Promise.reject(new Error("down")), () => { throw new Error("broken"); }, async () => null, async () => ({}), async () => ({ usd: 0, decimals: 2 }), async () => ({ usd: -1, decimals: 2 }), async () => ({ usd: NaN, decimals: 2 }), async () => ({ usd: 1 }), async () => ({ usd: 1, decimals: 1.5 })];

  for (const price of wrong) assert.deepEqual(await refusal(() => signIn(gate({ minUsd: 50, price, balance: async () => 10n ** 15n }).holders)), PRICE);
});

test("the last price stands for the price's age and an hour more, and at that moment stops", async (t) => {
  const { clock, market, held, start } = setup(t);
  const holders = start();
  await holders.priceNow();
  market.down = true;
  const wallet = newWallet();
  held.set(wallet, 5000n);

  clock.t = START + 61 * MINUTE;
  assert.deepEqual(await refusal(() => holders.holding(wallet, 0)), PRICE);
  clock.t = START + 61 * MINUTE - 1;

  assert.equal((await holders.holding(wallet, 0)).ok, true);
});

test("a holder's last balance stands for its age and an hour more, and at that moment stops", async () => {
  const down = { yes: false };
  const { clock, holders } = gate({ balance: async () => (down.yes ? Promise.reject(new Error("down")) : 5n) });
  const { pass, wallet } = await signIn(holders);
  down.yes = true;

  clock.t = START + 70 * MINUTE - 1;
  assert.equal(await holders.check(pass), wallet);
  clock.t = START + 70 * MINUTE;

  assert.deepEqual(await refusal(() => holders.check(pass)), LOOKUP);
});

test("a wallet last read empty isn't let in when it can't be read again", async () => {
  const down = { yes: false };
  const { clock, holders } = gate({ balance: async () => (down.yes ? Promise.reject(new Error("down")) : 0n) });
  await assert.rejects(signIn(holders), { code: "none" });
  down.yes = true;
  clock.t += MINUTE;

  assert.deepEqual(await refusal(() => signIn(holders)), LOOKUP);
});
