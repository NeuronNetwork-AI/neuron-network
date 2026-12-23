"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Keypair } = require("@solana/web3.js");
const { buildSignIn, parseSignIn } = require("../sign-in-message.ts");

const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";

test("the sign-in message reads back as it was made, and nothing else does", () => {
  const wallet = Keypair.generate().publicKey.toBase58();
  const message = buildSignIn({ wallet, chain: CHAIN, time: "2026-12-18T12:00:00.000Z" });
  assert.deepStrictEqual(parseSignIn(message), { wallet, chain: CHAIN, time: "2026-12-18T12:00:00.000Z" });
  assert.ok(message.includes("moves no funds"));
  for (const other of [`${message}\n`, ` ${message}`, message.replace("holder", "Holder"), message.replace(wallet, "nobody"), `${message}\n\nTo: Lily`, "", null, 7, message.repeat(3)]) {
    assert.strictEqual(parseSignIn(other), null);
  }
});
