import { ed25519 } from "@noble/curves/ed25519";
import { Keypair, PublicKey } from "@solana/web3.js";
import fs from "node:fs";
import path from "node:path";
import { isMissing, readInvited, readRequests, readStanding, wordsOf } from "./writers.ts";
import type { Standing } from "./writers.ts";

export const LINKS_FILE = "lane-links.json";
export const GATE_HEADING = "Neuron Network: the gate says which wallets may lend";
export const TRIAL_ANSWERS = 100;
export const STATUSES = ["waiting for its card check", "waiting for the gate", "trial", "working", "paused by the gate", "out", "removed", "blocked"] as const;
const WALLET_MAX_AGE_MS = 60_000;
const VERSION = 1;
const BLOCK_AFTER = 3;

export type MachineStatus = (typeof STATUSES)[number];
export type Link = { wallet: string; at: number; letIn: boolean };
export type Machine = { key: string; status: MachineStatus; written: number; wrong: number };
export type JoiningMachine = { key: string; job: "writes"; since: string | null; step: "linked" | "asked" };
export type LinkToSign = { message: string; at: number };
type Seen = { written?: number; wrong: number };

export const isAddress = (s: unknown): s is string => {
  try {
    return typeof s === "string" && new PublicKey(s).toBase58() === s;
  } catch {
    return false;
  }
};

export function linkMessage({ wallet, machine, chain, at }: { wallet: string; machine: string; chain: string; at: number }): string {
  return `Neuron Network: link a machine to my wallet\n\nWallet: ${wallet}\nMachine: ${machine}\nChain: ${chain}\nTime: ${at}\n\nSigning this costs nothing and moves no funds. It says this wallet owns that machine.`;
}

export function readLinks(dataDir: string): Map<string, Link> {
  let kept: unknown;
  try {
    kept = JSON.parse(fs.readFileSync(path.join(dataDir, LINKS_FILE), "utf8"));
  } catch (e) {
    if (isMissing(e)) return new Map();
    throw e;
  }
  if (!kept || typeof kept !== "object" || Array.isArray(kept)) throw new Error(`${LINKS_FILE} isn't a list of links`);
  return new Map(Object.entries(kept as Record<string, Link>).map(([machine, l]) => [machine, { wallet: l.wallet, at: l.at, letIn: l.letIn === true }]));
}

export function joining(dataDir: string, first: string[], now = Date.now() / 1000): JoiningMachine[] {
  const listed = new Set(readInvited(dataDir, first));
  const rows = new Map<string, JoiningMachine>();
  for (const [key, link] of readLinks(dataDir)) {
    if (!link.letIn && !listed.has(key)) rows.set(key, { key, job: "writes", since: new Date(link.at * 1000).toISOString(), step: "linked" });
  }
  for (const key of readRequests(dataDir, now)) {
    if (!listed.has(key) && !rows.has(key)) rows.set(key, { key, job: "writes", since: null, step: "asked" });
  }
  return [...rows.values()];
}

export function signedGate({ key, chain, passing, at }: { key: Keypair; chain: string; passing: string[]; at: number }) {
  const body = `${GATE_HEADING}\n${JSON.stringify({ v: VERSION, genesis: chain, at, call: { passing } })}`;
  const signature = Buffer.from(ed25519.sign(Buffer.from(body), key.secretKey.slice(0, 32))).toString("base64");
  return { body, signature, key: key.publicKey.toBase58() };
}

type MachineFacts = { link: Pick<Link, "letIn">; invited: boolean; requested: boolean; standing: Seen; chances: number; passes: boolean; blocked: boolean };

function machineStatus({ link, invited, requested, standing, chances, passes, blocked }: MachineFacts): MachineStatus {
  if (standing.wrong >= chances) return "out";
  if (blocked) return "blocked";
  if (link.letIn && !invited) return "removed";
  if (!invited) return requested ? "waiting for the gate" : "waiting for its card check";
  if (!passes) return "paused by the gate";
  return (standing.written ?? 0) >= TRIAL_ANSWERS ? "working" : "trial";
}

type WalletFacts = { links: Map<string, Pick<Link, "wallet" | "letIn">>; invited: string[]; requests: string[]; standing: Record<string, Seen>; chances: number; passing: Set<string>; wallet: string };

export function machineRows({ links, invited, requests, standing, chances, passing, wallet }: WalletFacts): Machine[] {
  const mine = [...links].filter(([, link]) => link.wallet === wallet);
  const out = mine.filter(([key]) => (standing[key]?.wrong ?? 0) >= chances).length;
  return mine.map(([key, link]) => {
    const seen = standing[key] || { written: 0, wrong: 0 };
    const status = machineStatus({ link, invited: invited.includes(key), requested: requests.includes(key), standing: seen, chances, passes: passing.has(wallet), blocked: out >= BLOCK_AFTER });
    return { key, status, written: seen.written || 0, wrong: seen.wrong || 0 };
  });
}

export type LendingParts = {
  dataDir: string;
  first?: string[];
  chances: number;
  holders: { holding: (wallet: string, maxAgeMs: number) => Promise<{ ok: boolean }> };
  access: { of: (kind: string, id: string, fallback: string) => string };
  chain: () => string;
  key: Keypair;
  fetch?: (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number }>;
  now?: () => number;
  log?: (line: string) => void;
};

export class Lending {
  readonly #parts: Required<LendingParts>;
  #lastAt = 0;

  constructor({ first = [], fetch = globalThis.fetch, now = Date.now, log = () => {}, ...parts }: LendingParts) {
    this.#parts = { first, fetch, now, log, ...parts };
  }

  linkedWallets(): string[] {
    return [...new Set([...readLinks(this.#parts.dataDir).values()].map((l) => l.wallet))];
  }

  async passes(wallet: string): Promise<boolean> {
    const { access, holders } = this.#parts;
    if (access.of("tools", "lend", "gated") === "free") return true;
    try {
      return (await holders.holding(wallet, WALLET_MAX_AGE_MS)).ok === true;
    } catch {
      return false;
    }
  }

  async passing(wallets = this.linkedWallets()): Promise<Set<string>> {
    const found = await Promise.all(wallets.map(async (w) => ((await this.passes(w)) ? w : null)));
    return new Set(found.filter((w): w is string => Boolean(w)));
  }

  async push(nodeUrl: string): Promise<boolean> {
    const { now, log, key, chain, fetch } = this.#parts;
    let passing;
    try {
      passing = [...(await this.passing())];
    } catch (e) {
      log(`lending: the links couldn't be read (${wordsOf(e)}): the gate says nothing`);
      return false;
    }
    this.#lastAt = Math.max(this.#lastAt + 1, Math.floor(now() / 1000));
    const made = signedGate({ key, chain: chain(), passing, at: this.#lastAt });
    try {
      const r = await fetch(`${nodeUrl}/sync/work/gate`, { method: "POST", headers: { "x-neuron-key": made.key, "x-neuron-signature": made.signature }, body: made.body });
      if (r.ok) return true;
      log(`lending: the node didn't take the gate's word (${r.status})`);
      return false;
    } catch (e) {
      log(`lending: the node couldn't be told which wallets pass (${wordsOf(e)})`);
      return false;
    }
  }

  prepareLink({ wallet, machine }: { wallet: string; machine: string }): LinkToSign {
    if (!isAddress(wallet)) throw new Error("That isn't a Solana wallet address.");
    if (!isAddress(machine)) throw new Error("That isn't a machine's address.");
    const at = Math.floor(this.#parts.now() / 1000);
    return { message: linkMessage({ wallet, machine, chain: this.#parts.chain(), at }), at };
  }

  async mine(wallet: string): Promise<Machine[]> {
    const { dataDir, first, chances, now } = this.#parts;
    const passing = await this.passing([wallet]);
    const standing: Record<string, Standing> = readStanding(dataDir);
    return machineRows({ links: readLinks(dataDir), invited: readInvited(dataDir, first), requests: readRequests(dataDir, now() / 1000), standing, chances, passing, wallet });
  }
}

type LendingAnswer =
  | { status: 200; body: LinkToSign | { machines: Machine[] } }
  | { status: 400 | 404 | 429 | 500; body: { error: string; message: string } };

export type OpenLending = Pick<Lending, "prepareLink" | "mine">;

export async function lendingRoute({ lending, path: at, query, allowed }: { lending: OpenLending | null; path: string; query: URLSearchParams; allowed: () => boolean }): Promise<LendingAnswer | null> {
  const link = at === "/feed/operators/link";
  if (!link && at !== "/feed/operators/mine") return null;
  if (!lending) return { status: 404, body: { error: "lend", message: "Lending a graphics card isn't open here." } };
  if (!allowed()) return { status: 429, body: { error: "rate", message: "Too many requests; try again in a few seconds" } };
  const wallet = query.get("wallet") || "";
  if (link) {
    try {
      return { status: 200, body: lending.prepareLink({ wallet, machine: query.get("machine") || "" }) };
    } catch (e) {
      return { status: 400, body: { error: "address", message: wordsOf(e) } };
    }
  }
  if (!isAddress(wallet)) return { status: 400, body: { error: "wallet", message: "That isn't a Solana wallet address." } };
  try {
    return { status: 200, body: { machines: await lending.mine(wallet) } };
  } catch {
    return { status: 500, body: { error: "read", message: "The machines couldn't be listed just now." } };
  }
}

type GateSettings = { LANE_GATE_KEY_FILE?: string | undefined; LANE_GATE_KEY?: string | undefined };
const NOT_A_KEYPAIR = "The gate key isn't a keypair's JSON, a list of 64 numbers";

function keypairNumbers(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(NOT_A_KEYPAIR);
  }
}

export function gateKey(env: GateSettings, readFile = (file: string) => fs.readFileSync(file, "utf8")): Keypair | null {
  if (env.LANE_GATE_KEY_FILE && env.LANE_GATE_KEY) throw new Error("Set LANE_GATE_KEY_FILE or LANE_GATE_KEY, not both");
  const text = env.LANE_GATE_KEY_FILE ? readFile(env.LANE_GATE_KEY_FILE) : env.LANE_GATE_KEY;
  if (!text) return null;
  const numbers = keypairNumbers(text);
  if (!Array.isArray(numbers) || numbers.length !== 64) throw new Error(NOT_A_KEYPAIR);
  return Keypair.fromSecretKey(Uint8Array.from(numbers as number[]));
}
