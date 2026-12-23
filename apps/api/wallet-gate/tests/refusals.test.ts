import test from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import { Holders, HolderError } from "../index.ts";
import { CHAIN, DAY, MINUTE, START, anyBalance, newWallet, signIn, signatureOf } from "./holders-bench.ts";
import type { HoldersOptions } from "../holders.ts";

async function refusal(answer: () => Promise<unknown>) {
  try {
    await answer();
  } catch (e) {
    assert.ok(e instanceof HolderError, `${e}`);
    return [e.code, e.status, e.message, e.retryIn];
  }
  return assert.fail("let in");
}

function gate(options: Partial<HoldersOptions> = {}) {
  const clock = { t: START };
  const world = { amount: 5n };
  const holders = new Holders({ chain: () => CHAIN, now: () => clock.t, balance: async () => world.amount, ...options });
  return { clock, world, holders };
}

const LOOKUP = ["lookup", 503, "Solana couldn't be asked about the wallet just now. Try again in a minute.", 60];
const PASS = ["pass", 401, "Sign in with your wallet again to use this model.", undefined];

test("each thing wrong with a sign-in is refused in its own words", async () => {
  const { clock, holders } = gate();
  const keypair = Keypair.generate();
  const message = holders.prepare({ wallet: keypair.publicKey.toBase58() });
  const post = (text: string, signer = keypair) => () => holders.signIn({ message: text, signature: signatureOf(signer, text) });
  const at = (ms: number) => message.replace(/^Time: .*$/m, `Time: ${new Date(clock.t + ms).toISOString()}`);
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

test("a wallet whose balance never answered is turned away, whatever went wrong", async () => {
  const wrong: (() => unknown)[] = [async () => Promise.reject(new Error("down")), () => { throw new Error("broken"); }, async () => "5", async () => 5, async () => null, async () => undefined, async () => -1n, async () => ({ amount: "5" }), async () => ({ amount: -1n, slot: 9 })];

  for (const balance of wrong) assert.deepEqual(await refusal(() => signIn(gate({ balance: anyBalance(balance) }).holders)), LOOKUP);
});

test("a wallet is turned away while neither provider can be reached and it was never read", async () => {
  const { holders } = gate();
  holders.setUnknown(true);

  assert.deepEqual(await refusal(() => signIn(holders)), LOOKUP);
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
