"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Keypair } = require("@solana/web3.js");
const { isAddress } = require("./address.ts");


test("a key's address is one, and other text and other values aren't", () => {
  const address = Keypair.generate().publicKey.toBase58();

  assert.equal(isAddress(address), true);
  for (const other of ["", "nope", `${address} `, `${address}1`, address.slice(1), "0OIl", undefined, null, 7, [address]]) assert.equal(isAddress(other), false, String(other));
});
