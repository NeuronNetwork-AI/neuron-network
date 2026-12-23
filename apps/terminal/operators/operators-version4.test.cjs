"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { Keypair } = require("@solana/web3.js");
const { parseReport, HEADING } = require("./operators.cjs");

const address = () => Keypair.generate().publicKey.toBase58();

test("a version 4 report may name 16 models taken as recorded", () => {
  const recorded = Array.from({ length: 16 }, address);
  const body = { v: 4, genesis: address(), key: address(), slot: 1200, blockhash: address(), stateRoot: "ab".repeat(32), since: 1797000000, from: 1000, checked: 200, answers: { mode: "all", from: 1100, seen: 7, run: 7, taken: 5, recorded }, software: "neuron-node 0.1.0", at: 1797000600 };

  const report = parseReport(`${HEADING}\n${JSON.stringify(body)}`);

  assert.equal(report?.answers.recorded.length, 16);
});
