import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { Lending } from "../lending.ts";
import type { LendingParts } from "../lending.ts";
import { readLinks, LINKS_FILE, STANDING_FILE, INVITED_FILE, REQUESTS_FILE } from "../node-files.ts";
import { signedGate, GATE_HEADING } from "../gate.ts";
import { machineRows, joining } from "../machines.ts";
import type { Seen } from "../machines.ts";

const WALLET_A = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const WALLET_B = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const M1 = "11111111111111111111111111111112";
const M2 = "11111111111111111111111111111113";
const M3 = "11111111111111111111111111111114";
const CHAIN = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";

type Kept = { links?: object; invited?: string[]; requests?: object; standing?: object };
type Fetch = NonNullable<LendingParts["fetch"]>;
type Lent = { rich?: string[]; mode?: string; fetch?: Fetch; now?: () => number; key?: Keypair };
type Wallet = { links: Record<string, { wallet: string; letIn: boolean }>; invited?: string[]; requests?: string[]; standing?: Record<string, Seen>; passing?: string[] };

function dirWith({ links = {}, invited = [], requests = {}, standing = {} }: Kept = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lending-"));
  fs.writeFileSync(path.join(dir, LINKS_FILE), JSON.stringify(links));
  fs.writeFileSync(path.join(dir, INVITED_FILE), JSON.stringify({ keys: invited, lastChangeAt: 0 }));
  fs.writeFileSync(path.join(dir, REQUESTS_FILE), JSON.stringify(requests));
  fs.writeFileSync(path.join(dir, STANDING_FILE), JSON.stringify(standing));
  return dir;
}

const holdersOf = (rich: string[] | "down", calls: string[] = []) => ({
  holding: async (wallet: string) => {
    calls.push(wallet);
    if (rich === "down") throw new Error("Solana couldn't be asked");
    return { ok: rich.includes(wallet) };
  },
});
const accessOf = (mode: string) => ({ of: (kind: string, id: string, fallback: string) => (kind === "tools" && id === "lend" ? mode : fallback) });

function lending(dir: string, { rich = [], mode = "gated", fetch, now = () => 1_800_000_000_000, key = Keypair.generate() }: Lent = {}): Lending {
  return new Lending({ site: "https://neuronnetwork.dev", dataDir: dir, first: [], chances: 3, holders: holdersOf(rich), access: accessOf(mode), chain: () => CHAIN, key, ...(fetch ? { fetch } : {}), now, log: () => {} });
}

test("the words that link a machine name the site, the wallet, the machine, the chain and when they run out", () => {
  const made = lending(dirWith()).prepareLink({ wallet: WALLET_A, machine: M1 });

  assert.equal(
    made.sign.replace(/^Nonce: [0-9a-f]{16}$/m, "Nonce: 3f9a1c7e5b2d4860"),
    [
      "neuronnetwork.dev wants you to sign in with your Solana account:",
      WALLET_A,
      "",
      `Link machine ${M1} to my wallet. This says the wallet owns that machine. Signing costs nothing and moves no funds.`,
      "",
      "URI: https://neuronnetwork.dev",
      "Version: 1",
      "Nonce: 3f9a1c7e5b2d4860",
      "Issued At: 2027-01-15T08:00:00.000Z",
      "Expiration Time: 2027-01-15T08:05:00.000Z",
      "Resources:",
      `- urn:neuron:chain:${CHAIN}`,
    ].join("\n"),
  );
});

test("a link isn't prepared for what isn't an address", () => {
  const l = lending(dirWith());

  assert.throws(() => l.prepareLink({ wallet: "nope", machine: M1 }), /wallet/);
  assert.throws(() => l.prepareLink({ wallet: WALLET_A, machine: "nope" }), /machine/);
});

test("the links the node keeps are read by machine, with the wallet and whether it was let in", () => {
  const dir = dirWith({ links: { [M1]: { wallet: WALLET_A, at: 5, letIn: true }, [M2]: { wallet: WALLET_B, at: 6, letIn: false } } });
  assert.deepEqual([...readLinks(dir)], [
    [M1, { wallet: WALLET_A, at: 5, letIn: true }],
    [M2, { wallet: WALLET_B, at: 6, letIn: false }],
  ]);
  assert.equal(readLinks(fs.mkdtempSync(path.join(os.tmpdir(), "lending-none-"))).size, 0, "no file, no links");
});

test("what the gate tells the node is signed by the gate's key, for this chain and this time, and says which wallets pass", () => {
  const key = Keypair.generate();
  const made = signedGate({ key, chain: CHAIN, passing: [WALLET_A, WALLET_B], at: 1_800_000_000 });
  const [heading, json] = made.body.split("\n");
  assert.equal(heading, GATE_HEADING);
  assert.deepEqual(JSON.parse(json ?? ""), { v: 1, genesis: CHAIN, at: 1_800_000_000, call: { passing: [WALLET_A, WALLET_B] } });
  assert.equal(made.key, key.publicKey.toBase58());
  assert.ok(ed25519.verify(Buffer.from(made.signature, "base64"), Buffer.from(made.body), key.publicKey.toBytes()));
});

test("the wallets that pass are the linked ones the gate lets lend, each asked once", async () => {
  const dir = dirWith({ links: { [M1]: { wallet: WALLET_A, at: 1, letIn: false }, [M2]: { wallet: WALLET_A, at: 1, letIn: false }, [M3]: { wallet: WALLET_B, at: 1, letIn: false } } });
  const calls: string[] = [];
  const l = new Lending({ site: "https://neuronnetwork.dev", dataDir: dir, first: [], chances: 3, holders: holdersOf([WALLET_A], calls), access: accessOf("gated"), chain: () => CHAIN, key: Keypair.generate(), now: () => 0, log: () => {} });
  assert.deepEqual([...(await l.passing())], [WALLET_A]);
  assert.deepEqual(calls.sort(), [WALLET_A, WALLET_B].sort());
});

test("a wallet whose balance can't be told doesn't pass, and when lending is free every linked wallet does", async () => {
  const links = { [M1]: { wallet: WALLET_A, at: 1, letIn: false }, [M3]: { wallet: WALLET_B, at: 1, letIn: false } };
  const down = new Lending({ site: "https://neuronnetwork.dev", dataDir: dirWith({ links }), first: [], chances: 3, holders: holdersOf("down"), access: accessOf("gated"), chain: () => CHAIN, key: Keypair.generate(), now: () => 0, log: () => {} });
  assert.deepEqual([...(await down.passing())], []);
  const free = lending(dirWith({ links }), { mode: "free" });
  assert.deepEqual([...(await free.passing())].sort(), [WALLET_A, WALLET_B].sort());
});

test("telling the node posts the signed gate to its work route and says whether it was taken", async () => {
  const dir = dirWith({ links: { [M1]: { wallet: WALLET_A, at: 1, letIn: false } } });
  const sent: { url: string; init: Parameters<Fetch>[1] }[] = [];
  const key = Keypair.generate();
  const l = lending(dir, { rich: [WALLET_A], key, fetch: async (url, init) => (sent.push({ url, init }), { ok: true, status: 200 }) });
  assert.equal(await l.push("http://node:8899"), true);
  assert.equal(sent.length, 1);
  const [call] = sent;
  assert.ok(call);
  assert.equal(call.url, "http://node:8899/sync/work/gate");
  assert.equal(call.init.method, "POST");
  assert.equal(call.init.headers["x-neuron-key"], key.publicKey.toBase58());
  assert.ok(ed25519.verify(Buffer.from(call.init.headers["x-neuron-signature"] ?? "", "base64"), Buffer.from(call.init.body), key.publicKey.toBytes()));
  assert.deepEqual(JSON.parse(call.init.body.split("\n")[1] ?? "").call.passing, [WALLET_A]);
});

test("a gate the node didn't take, or couldn't be reached, is said and is not thrown", async () => {
  const dir = dirWith({ links: { [M1]: { wallet: WALLET_A, at: 1, letIn: false } } });
  const said: string[] = [];
  const make = (fetch: Fetch) => new Lending({ site: "https://neuronnetwork.dev", dataDir: dir, first: [], chances: 3, holders: holdersOf([WALLET_A]), access: accessOf("gated"), chain: () => CHAIN, key: Keypair.generate(), fetch, now: () => 0, log: (m) => said.push(m) });
  assert.equal(await make(async () => ({ ok: false, status: 403 })).push("http://node:1"), false);
  assert.equal(await make(async () => { throw new Error("down"); }).push("http://node:1"), false);
  assert.equal(said.length, 2);
  assert.match(said[0] ?? "", /403/);
  assert.match(said[1] ?? "", /down/);
});

const SEEN = { written: 0, late: 0, wrong: 0 };
function rows(over: Wallet) {
  return machineRows({ links: new Map(Object.entries(over.links)), invited: over.invited || [], requests: over.requests || [], standing: over.standing || {}, chances: 3, passing: new Set(over.passing || []), wallet: WALLET_A });
}

test("a linked machine that hasn't asked to join is waiting for its card check", () => {
  assert.deepEqual(rows({ links: { [M1]: { wallet: WALLET_A, letIn: false } } }), [{ key: M1, status: "waiting for its card check", written: 0, wrong: 0 }]);
});

test("a machine that asked to join while its wallet doesn't pass the gate waits for the gate", () => {
  assert.equal(rows({ links: { [M1]: { wallet: WALLET_A, letIn: false } }, requests: [M1] })[0]?.status, "waiting for the gate");
});

test("a machine let in is on trial until it has 100 correct answers, then it works", () => {
  const links = { [M1]: { wallet: WALLET_A, letIn: true }, [M2]: { wallet: WALLET_A, letIn: true } };
  const found = rows({ links, invited: [M1, M2], passing: [WALLET_A], standing: { [M1]: { ...SEEN, written: 99 }, [M2]: { ...SEEN, written: 100 } } });
  assert.deepEqual(found.map((r) => [r.key, r.status, r.written]), [[M1, "trial", 99], [M2, "working", 100]]);
});

test("a machine let in whose wallet stops passing is paused by the gate", () => {
  assert.equal(rows({ links: { [M1]: { wallet: WALLET_A, letIn: true } }, invited: [M1] })[0]?.status, "paused by the gate");
});

test("a machine with three wrong answers is out, and one the team took off the list is removed", () => {
  const links = { [M1]: { wallet: WALLET_A, letIn: true }, [M2]: { wallet: WALLET_A, letIn: true } };
  const found = rows({ links, invited: [M1], passing: [WALLET_A], standing: { [M1]: { ...SEEN, wrong: 3 } } });
  assert.deepEqual(found.map((r) => [r.key, r.status, r.wrong]), [[M1, "out", 3], [M2, "removed", 0]]);
});

test("only the machines linked to the wallet are shown, and the gate is asked about that wallet alone", async () => {
  const dir = dirWith({ links: { [M1]: { wallet: WALLET_A, at: 1, letIn: true }, [M3]: { wallet: WALLET_B, at: 1, letIn: true } }, invited: [M1, M3] });
  const calls: string[] = [];
  const l = new Lending({ site: "https://neuronnetwork.dev", dataDir: dir, first: [], chances: 3, holders: holdersOf([WALLET_A], calls), access: accessOf("gated"), chain: () => CHAIN, key: Keypair.generate(), now: () => 0, log: () => {} });
  assert.deepEqual((await l.mine(WALLET_A)).map((r) => [r.key, r.status]), [[M1, "trial"]]);
  assert.deepEqual(calls, [WALLET_A]);
});

test("machines joining are the linked ones not let in and the ones that asked, never one the node lists", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "joining-"));
  const address = () => Keypair.generate().publicKey.toBase58();
  const [linked, letIn, asked, listed] = [address(), address(), address(), address()];
  const wallet = Keypair.generate().publicKey.toBase58();
  fs.writeFileSync(path.join(dir, LINKS_FILE), JSON.stringify({ [linked]: { wallet, at: 1797000000, letIn: false }, [letIn]: { wallet, at: 1797000000, letIn: true } }));
  fs.writeFileSync(path.join(dir, "lane-requests.json"), JSON.stringify({ [asked]: 1797000000, [listed]: 1797000000 }));
  fs.writeFileSync(path.join(dir, "lane-invited.json"), JSON.stringify({ keys: [letIn, listed], at: 1 }));
  const rows = joining({ dataDir: dir, first: [], now: 1797000100 });
  assert.deepEqual(rows.map((r) => [r.key, r.step]), [[linked, "linked"], [asked, "asked"]]);
  assert.equal(rows[0]?.since, new Date(1797000000 * 1000).toISOString());
});
