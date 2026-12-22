"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Keypair } = require("@solana/web3.js");
const { Holders } = require("./holders.cjs");

const START = Date.parse("2026-12-21T14:00:00.000Z");
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const newWallet = () => Keypair.generate().publicKey.toBase58();

function setup(t, { limits = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-locks-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "holder-locks.json");
  const clock = { t: START };
  const market = { usd: 1, down: false };
  const held = new Map();
  const said = [];
  const price = async () => {
    if (market.down) throw new Error("no answer");
    return { usd: market.usd, decimals: 2 };
  };
  const start = (locksFile = file) =>
    new Holders({ chain: () => "chain", now: () => clock.t, balance: async (wallet) => held.get(wallet), price, minUsd: 50, limits, locksFile, log: (m) => said.push(m) });
  const enters = async (holders, amount, wallet = newWallet()) => {
    held.set(wallet, amount);
    return { wallet, ok: (await holders.holding(wallet, 0)).ok };
  };
  return { dir, file, clock, market, held, said, start, enters };
}

module.exports = { START, MINUTE, DAY, newWallet, setup };
