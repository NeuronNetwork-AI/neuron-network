"use strict";

const { Keypair } = require("@solana/web3.js");
const { ed25519 } = require("@noble/curves/ed25519");
const { Operators } = require("./operators.ts");
const { HEADING } = require("./report.ts");

const CHAIN = "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B";
const MINUTE = 60_000;
const hashOf = (slot) => Keypair.fromSeed(Buffer.alloc(32, slot % 251)).publicKey.toBase58();
const rootOf = (slot) => (slot % 251).toString(16).padStart(2, "0").repeat(32);

function setup(limits) {
  const clock = { t: Date.parse("2026-12-11T12:00:00.000Z") };
  const make = () => new Operators({ chain: CHAIN, limits, tip: async () => 5000, block: async (slot) => ({ blockhash: hashOf(slot), stateRoot: rootOf(slot) }), now: () => clock.t });
  return { operators: make(), clock, make };
}

function operator(operators, clock, log = []) {
  const kp = Keypair.generate();
  const key = kp.publicKey.toBase58();
  const report = async (slot, { from = 4000, differs, after = 10 * MINUTE, chain = CHAIN, madeAt = 0 } = {}) => {
    clock.t += after;
    const body = { v: 1, genesis: chain, key, slot, blockhash: hashOf(slot), stateRoot: rootOf(slot), since: 1797000000, from, checked: slot - from, software: "neuron-node 0.1.0", at: Math.floor(clock.t / 1000) + madeAt, ...(differs === undefined ? {} : { disagrees: { slot: differs, details: [] } }) };
    const message = `${HEADING}\n${JSON.stringify(body)}`;
    const signature = Buffer.from(ed25519.sign(Buffer.from(message, "utf8"), kp.secretKey.slice(0, 32))).toString("base64");
    const entry = await operators.take({ message, signature }, key);
    operators.taken(entry);
    log.push(entry);
  };
  const listed = async (more = {}) => {
    for (const slot of [4980, 4981, 4982]) await report(slot, more);
  };
  const row = (list = operators) => list.list().list.find((f) => f.key === key);
  return { key, report, listed, row };
}

async function twoListed(log) {
  const { operators, clock, make } = setup();
  const [a, b] = [operator(operators, clock, log), operator(operators, clock, log)];
  await a.listed();
  await b.listed();
  return { operators, clock, make, a, b };
}

module.exports = { CHAIN, MINUTE, operator, setup, twoListed };
