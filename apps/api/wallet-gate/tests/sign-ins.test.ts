import test from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@solana/web3.js";
import { newWords, type WalletWords, wordsToSign } from "../../signatures/index.ts";
import { CHAIN, MINUTE, newWallet, SITE, START, signatureOf } from "./holders-bench.ts";
import { LIMITS } from "../limits.ts";
import { SignIns } from "../sign-ins.ts";

const SIGN_IN = "Sign in as a NEURON holder.";

function setup() {
  const clock = { t: START };
  const opened = () => new SignIns({ site: SITE, statement: SIGN_IN, chain: () => CHAIN, now: () => clock.t, limits: LIMITS });
  const keypair = Keypair.generate();
  const wallet = keypair.publicKey.toBase58();
  const signed = (message: string) => ({ message, signature: signatureOf(keypair, message) });
  const made = (changed: Partial<WalletWords> = {}) => signed(wordsToSign({ ...newWords({ site: SITE, wallet, statement: SIGN_IN, chain: CHAIN, now: clock.t }), ...changed }).sign);
  return { clock, opened, signIns: opened(), wallet, signed, made };
}

const at = (ms: number): string => new Date(START + ms).toISOString();

test("the words this server gives sign their wallet in", () => {
  const { signIns, wallet, signed } = setup();

  const { sign } = signIns.wordsFor(wallet);

  assert.equal(signIns.walletThatSigned(signed(sign), "1.1.1.1"), wallet);
});

const NOT_OURS: [what: string, changed: Partial<WalletWords>, code: string][] = [
  ["another site", { site: "https://neuronnetwork.example" }, "site"],
  ["the same name without a secure connection", { site: "http://neuronnetwork.dev" }, "site"],
  ["linking a machine", { statement: "Link machine 11111111111111111111111111111112 to my wallet." }, "action"],
  ["another chain", { chain: newWallet() }, "chain"],
  ["longer than five minutes", { expiresAt: at(5 * MINUTE + 1) }, "stale"],
  ["more than a minute from now", { issuedAt: at(MINUTE + 1), expiresAt: at(2 * MINUTE) }, "stale"],
  ["another wallet", { wallet: newWallet() }, "signature"],
];
for (const [what, changed, code] of NOT_OURS) {
  test(`words signed for ${what} are refused`, () => {
    const { signIns, made } = setup();

    assert.throws(() => signIns.walletThatSigned(made(changed), "1.1.1.1"), { code });
    assert.equal(signIns.used.size, 0);
  });
}

test("words count for five minutes to the millisecond", () => {
  const { clock, signIns, wallet, made } = setup();
  const [last, late] = [made(), made()];

  clock.t += 5 * MINUTE;
  assert.equal(signIns.walletThatSigned(last, "1.1.1.1"), wallet);
  clock.t += 1;
  assert.throws(() => signIns.walletThatSigned(late, "1.1.1.1"), { code: "stale" });
});

test("a sign-in used before a restart can't be used again after it", () => {
  const { clock, opened, signIns, wallet, made } = setup();
  const signed = made();
  signIns.walletThatSigned(signed, "1.1.1.1");

  clock.t += 1;
  const restarted = opened();

  assert.throws(() => restarted.walletThatSigned(signed, "1.1.1.1"), { code: "stale" });
  assert.equal(restarted.walletThatSigned(made(), "1.1.1.1"), wallet);
});

test("a used sign-in is remembered until its words run out, and then forgotten", () => {
  const { clock, signIns, made } = setup();
  const signed = made();
  signIns.walletThatSigned(signed, "1.1.1.1");

  clock.t += 5 * MINUTE;
  signIns.sweep();
  assert.throws(() => signIns.walletThatSigned(signed, "1.1.1.1"), { code: "again" });
  assert.equal(signIns.used.size, 1);
  clock.t += 1;
  signIns.sweep();

  assert.equal(signIns.used.size, 0);
  assert.throws(() => signIns.walletThatSigned(signed, "1.1.1.1"), { code: "stale" });
});

test("an address that has not signed in for ten minutes is forgotten", () => {
  const { clock, signIns, made } = setup();
  signIns.walletThatSigned(made(), "1.1.1.1");

  clock.t += 10 * MINUTE - 1;
  signIns.sweep();
  assert.equal(signIns.byClient.size, 1);
  clock.t += 1;
  signIns.sweep();

  assert.equal(signIns.byClient.size, 0);
});
