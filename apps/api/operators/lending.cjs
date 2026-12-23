"use strict";

const fs = require("fs");
const path = require("path");
const { PublicKey, Keypair } = require("@solana/web3.js");
const { ed25519 } = require("@noble/curves/ed25519");
const { readInvited, readRequests, readStanding } = require("./writers.cjs");

const LINKS_FILE = "lane-links.json";
const GATE_HEADING = "Neuron Network: the gate says which wallets may lend";
const TRIAL_ANSWERS = 100;
const STATUSES = ["waiting for its card check", "waiting for the gate", "trial", "working", "paused by the gate", "out", "removed", "blocked"];
const WALLET_MAX_AGE_MS = 60_000;
const VERSION = 1;
const BLOCK_AFTER = 3;

const isAddress = (s) => {
  try {
    return typeof s === "string" && new PublicKey(s).toBase58() === s;
  } catch {
    return false;
  }
};

function linkMessage({ wallet, machine, chain, at }) {
  return `Neuron Network: link a machine to my wallet\n\nWallet: ${wallet}\nMachine: ${machine}\nChain: ${chain}\nTime: ${at}\n\nSigning this costs nothing and moves no funds. It says this wallet owns that machine.`;
}

function readLinks(dataDir) {
  let kept;
  try {
    kept = JSON.parse(fs.readFileSync(path.join(dataDir, LINKS_FILE), "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return new Map();
    throw e;
  }
  if (!kept || typeof kept !== "object" || Array.isArray(kept)) throw new Error(`${LINKS_FILE} isn't a list of links`);
  return new Map(Object.entries(kept).map(([machine, l]) => [machine, { wallet: l.wallet, at: l.at, letIn: l.letIn === true }]));
}

/** Machines on their way in, for the Operators page: linked to a wallet and not let in yet, or
 *  asked to join and not listed. A key the node lists already is left out: it is on the list. */
function joining(dataDir, first, now = Date.now() / 1000) {
  const listed = new Set(readInvited(dataDir, first));
  const rows = new Map();
  for (const [key, link] of readLinks(dataDir)) {
    if (!link.letIn && !listed.has(key)) rows.set(key, { key, job: "writes", since: new Date(link.at * 1000).toISOString(), step: "linked" });
  }
  for (const key of readRequests(dataDir, now)) {
    if (!listed.has(key) && !rows.has(key)) rows.set(key, { key, job: "writes", since: null, step: "asked" });
  }
  return [...rows.values()];
}

function signedGate({ key, chain, passing, at }) {
  const body = `${GATE_HEADING}\n${JSON.stringify({ v: VERSION, genesis: chain, at, call: { passing } })}`;
  const signature = Buffer.from(ed25519.sign(Buffer.from(body), key.secretKey.slice(0, 32))).toString("base64");
  return { body, signature, key: key.publicKey.toBase58() };
}

function machineStatus({ link, invited, requested, standing, chances, passes, blocked = false }) {
  if (standing.wrong >= chances) return "out";
  if (blocked) return "blocked";
  if (link.letIn && !invited) return "removed";
  if (!invited) return requested ? "waiting for the gate" : "waiting for its card check";
  if (!passes) return "paused by the gate";
  return standing.written >= TRIAL_ANSWERS ? "working" : "trial";
}

function machineRows({ links, invited, requests, standing, chances, passing, wallet }) {
  const rows = [];
  const out = [...links].filter(([key, l]) => l.wallet === wallet && (standing[key] || { wrong: 0 }).wrong >= chances).length;
  for (const [key, link] of links) {
    if (link.wallet !== wallet) continue;
    const seen = standing[key] || { written: 0, wrong: 0 };
    const status = machineStatus({ link, invited: invited.includes(key), requested: requests.includes(key), standing: seen, chances, passes: passing.has(wallet), blocked: out >= BLOCK_AFTER });
    rows.push({ key, status, written: seen.written || 0, wrong: seen.wrong || 0 });
  }
  return rows;
}

class Lending {
  constructor({ dataDir, first = [], chances, holders, access, chain, key, fetch = globalThis.fetch, now = Date.now, log = () => {} }) {
    this.dataDir = dataDir;
    this.first = first;
    this.chances = chances;
    this.holders = holders;
    this.access = access;
    this.chain = chain;
    this.key = key;
    this.fetch = fetch;
    this.now = now;
    this.log = log;
    this.lastAt = 0;
  }

  linkedWallets() {
    return [...new Set([...readLinks(this.dataDir).values()].map((l) => l.wallet))];
  }

  async passes(wallet) {
    if (this.access.of("tools", "lend", "gated") === "free") return true;
    try {
      return (await this.holders.holding(wallet, WALLET_MAX_AGE_MS)).ok === true;
    } catch (e) {
      return false;
    }
  }

  async passing(wallets = this.linkedWallets()) {
    const found = await Promise.all(wallets.map(async (w) => ((await this.passes(w)) ? w : null)));
    return new Set(found.filter(Boolean));
  }

  async push(nodeUrl) {
    let passing;
    try {
      passing = [...(await this.passing())];
    } catch (e) {
      this.log(`lending: the links couldn't be read (${e.message}): the gate says nothing`);
      return false;
    }
    this.lastAt = Math.max(this.lastAt + 1, Math.floor(this.now() / 1000));
    const made = signedGate({ key: this.key, chain: this.chain(), passing, at: this.lastAt });
    try {
      const r = await this.fetch(`${nodeUrl}/sync/work/gate`, { method: "POST", headers: { "x-neuron-key": made.key, "x-neuron-signature": made.signature }, body: made.body });
      if (!r.ok) {
        this.log(`lending: the node didn't take the gate's word (${r.status})`);
        return false;
      }
      return true;
    } catch (e) {
      this.log(`lending: the node couldn't be told which wallets pass (${e.message})`);
      return false;
    }
  }

  prepareLink({ wallet, machine }) {
    if (!isAddress(wallet)) throw new Error("That isn't a Solana wallet address.");
    if (!isAddress(machine)) throw new Error("That isn't a machine's address.");
    const at = Math.floor(this.now() / 1000);
    return { message: linkMessage({ wallet, machine, chain: this.chain(), at }), at };
  }

  async mine(wallet) {
    const passing = await this.passing([wallet]);
    return machineRows({
      links: readLinks(this.dataDir),
      invited: readInvited(this.dataDir, this.first),
      requests: readRequests(this.dataDir, this.now() / 1000),
      standing: readStanding(this.dataDir),
      chances: this.chances,
      passing,
      wallet,
    });
  }
}

async function lendingRoute({ lending, path, query, allowed }) {
  const link = path === "/feed/operators/link";
  if (!link && path !== "/feed/operators/mine") return null;
  if (!lending) return { status: 404, body: { error: "lend", message: "Lending a graphics card isn't open here." } };
  if (!allowed()) return { status: 429, body: { error: "rate", message: "Too many requests; try again in a few seconds" } };
  if (link) {
    try {
      return { status: 200, body: lending.prepareLink({ wallet: query.get("wallet") || "", machine: query.get("machine") || "" }) };
    } catch (e) {
      return { status: 400, body: { error: "address", message: e.message } };
    }
  }
  const wallet = query.get("wallet") || "";
  if (!isAddress(wallet)) return { status: 400, body: { error: "wallet", message: "That isn't a Solana wallet address." } };
  try {
    return { status: 200, body: { machines: await lending.mine(wallet) } };
  } catch (e) {
    return { status: 500, body: { error: "read", message: "The machines couldn't be listed just now." } };
  }
}

/** The gate's keypair: the file LANE_GATE_KEY_FILE names, or the same JSON in LANE_GATE_KEY for a
 *  service with no place to keep a file. Never both, so it is clear which one is used. */
function gateKey(env, readFile = (p) => fs.readFileSync(p, "utf8")) {
  if (env.LANE_GATE_KEY_FILE && env.LANE_GATE_KEY) throw new Error("Set LANE_GATE_KEY_FILE or LANE_GATE_KEY, not both");
  const text = env.LANE_GATE_KEY_FILE ? readFile(env.LANE_GATE_KEY_FILE) : env.LANE_GATE_KEY;
  if (!text) return null;
  let bytes;
  try {
    bytes = JSON.parse(text);
  } catch {
    throw new Error("The gate key isn't a keypair's JSON, a list of 64 numbers");
  }
  if (!Array.isArray(bytes) || bytes.length !== 64) throw new Error("The gate key isn't a keypair's JSON, a list of 64 numbers");
  return Keypair.fromSecretKey(Uint8Array.from(bytes));
}

module.exports = { joining, gateKey, lendingRoute, Lending, linkMessage, readLinks, signedGate, machineRows, machineStatus, isAddress, LINKS_FILE, GATE_HEADING, TRIAL_ANSWERS, STATUSES };
