import type { Keypair } from "@solana/web3.js";
import { isAddress } from "./address.ts";
import { signedGate } from "./gate.ts";
import { machineRows } from "./machines.ts";
import type { Machine } from "./machines.ts";
import { readInvited, readLinks, readRequests, readStanding, wordsOf } from "./node-files.ts";

const WALLET_MAX_AGE_MS = 60_000;

export type LinkToSign = { message: string; at: number };

export function linkMessage({ wallet, machine, chain, at }: { wallet: string; machine: string; chain: string; at: number }): string {
  return `Neuron Network: link a machine to my wallet\n\nWallet: ${wallet}\nMachine: ${machine}\nChain: ${chain}\nTime: ${at}\n\nSigning this costs nothing and moves no funds. It says this wallet owns that machine.`;
}

export type LendingParts = {
  dataDir: string;
  first?: string[];
  chances: number;
  holders: { holding: (wallet: string, maxAgeMs: number) => Promise<{ ok: boolean }> };
  access: { of: (kind: "tools", id: string, fallback: "gated") => string };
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

  keepTelling({ nodeUrl, everyMs }: { nodeUrl: () => string; everyMs: number }): void {
    const { key, log } = this.#parts;
    const tell = (): unknown => this.push(nodeUrl()).catch((error: unknown) => log(`lending: ${wordsOf(error)}`));
    setInterval(tell, everyMs).unref();
    tell();
    log(`lending: ${key.publicKey.toBase58()} tells the node every ${everyMs / 1000} seconds which linked wallets pass the gate`);
  }

  prepareLink({ wallet, machine }: { wallet: string; machine: string }): LinkToSign {
    if (!isAddress(wallet)) throw new Error("That isn't a Solana wallet address.");
    if (!isAddress(machine)) throw new Error("That isn't a machine's address.");
    const at = Math.floor(this.#parts.now() / 1000);
    return { message: linkMessage({ wallet, machine, chain: this.#parts.chain(), at }), at };
  }

  async mine(wallet: string): Promise<Machine[]> {
    const { dataDir, first, chances, now, log } = this.#parts;
    const passing = await this.passing([wallet]);
    return machineRows({ links: readLinks(dataDir), invited: readInvited(dataDir, first, log), requests: readRequests(dataDir, now() / 1000, log), standing: readStanding(dataDir), chances, passing, wallet });
  }
}
