"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Keypair } = require("@solana/web3.js");
const { CHAIN, MINUTE, START, signatureOf } = require("../holders-bench.ts");
const { LIMITS } = require("../limits.ts");
const { SignIns } = require("../sign-ins.ts");

function setup() {
  const clock = { t: START };
  const signIns = new SignIns({ chain: () => CHAIN, now: () => clock.t, limits: LIMITS });
  const keypair = Keypair.generate();
  const wallet = keypair.publicKey.toBase58();
  const message = signIns.messageFor(wallet);
  return { clock, signIns, wallet, signed: { message, signature: signatureOf(keypair, message) } };
}

test("a used signature is remembered for as long as its message is fresh, and then forgotten", () => {
  const { clock, signIns, wallet, signed } = setup();
  assert.equal(signIns.walletThatSigned(signed, "1.1.1.1"), wallet);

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
  const { clock, signIns, signed } = setup();
  signIns.walletThatSigned(signed, "1.1.1.1");

  clock.t += 10 * MINUTE - 1;
  signIns.sweep();
  assert.equal(signIns.byClient.size, 1);
  clock.t += 1;
  signIns.sweep();

  assert.equal(signIns.byClient.size, 0);
});
