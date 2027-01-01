import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { LastAsked, Lending } from "../../index.ts";
import type { ShownWriter } from "../../reconnecting.ts";
import { lendersWho } from "../../tests/fixtures/lenders.ts";
import { address, CALLER, COLLECTING, dataDirWith, served } from "../../tests/fixtures/served.ts";
import type { Given } from "../../tests/fixtures/served.ts";
import { passOf } from "../../tests/fixtures/signed-in.ts";
import type { LendingParts } from "../lending.ts";

const CHAIN = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
const LENDER = Keypair.generate();
const WALLET = LENDER.publicKey.toBase58();
const [OTHER, WRITING, SHARED, LINKED, ASKED, GONE] = [address(), address(), address(), address(), address(), address()];
const SECONDS = Math.floor(Date.now() / 1000);
const FORTNIGHT = 14 * 24 * 60 * 60;
const KEPT_BY_THE_NODE = {
  "lane-operators.json": { [WRITING]: { written: 120, late: 2, wrong: 1, behind: 0 }, [SHARED]: { written: 7, late: 0, wrong: 3 } },
  "lane-invited.json": { keys: [SHARED, WRITING], at: 5 },
  "lane-requests.json": { [ASKED]: SECONDS, [GONE]: SECONDS - FORTNIGHT - 60 },
  "lane-cards.json": { [WRITING]: 2, [SHARED]: { cards: 1, card_bytes: 5, cardBytes: 25_769_803_776, shared: true } },
  "lane-links.json": {
    [WRITING]: { wallet: WALLET, at: SECONDS, signature: "s", letIn: true },
    [LINKED]: { wallet: WALLET, at: 1_797_000_000, signature: "s", letIn: false },
    [SHARED]: { wallet: OTHER, at: SECONDS, signature: "s", letIn: true },
  },
};

type GateCall = Parameters<NonNullable<LendingParts["fetch"]>>;
type Lent = Partial<LendingParts> & { ok?: boolean | undefined };
type LendingServer = Given & { files?: Record<string, unknown>; ok?: boolean };

function lendingOn(dataDir: string, { ok = true, ...given }: Lent = {}): Lending {
  return new Lending({ site: "https://neuronnetwork.dev", dataDir, first: [], chances: 3, holders: lendersWho(() => ok), access: { of: () => "gated" }, chain: () => CHAIN, key: Keypair.generate(), ...given });
}

async function lendingServer(t: TestContext, { files = KEPT_BY_THE_NODE, ok, ...parts }: LendingServer = {}) {
  const dataDir = dataDirWith(t, files);
  const lending = lendingOn(dataDir, { ok });
  const server = await served(t, { reports: COLLECTING, lists: { dataDir, first: [], chances: 3 }, lending, ...parts });
  const post = (name: string, body: object) => server.ask("POST", `/feed/operators/${name}`, { body: JSON.stringify(body) });
  const mine = () => post("mine", { pass: passOf(lending, LENDER) });
  return { dataDir, lending, ...server, post, mine };
}

test("the list shows the machines that write from the files the node keeps, those with most answers first", async (t) => {
  const { ask } = await lendingServer(t);

  const { body } = await ask("GET", "/feed/operators/list");

  assert.deepEqual(body.writers, [
    { key: WRITING, written: 120, late: 2, wrong: 1, out: false, cards: 2, reconnecting: false, software: null, old: false, models: [] },
    { key: SHARED, written: 7, late: 0, wrong: 3, out: true, cards: 1, cardBytes: 25_769_803_776, shared: true, reconnecting: false, software: null, old: false, models: [] },
  ]);
  assert.deepEqual(body.pending, [
    { key: LINKED, job: "writes", since: "2026-12-11T14:40:00.000Z", step: "linked" },
    { key: ASKED, job: "writes", since: null, step: "asked" },
  ]);
});

test("a machine that asked for work just before the restart shows as reconnecting, from the file the server kept", async (t) => {
  const startedAt = Date.now();
  const kept = dataDirWith(t, { "asked.json": { [WRITING]: startedAt - 60_000, [SHARED]: startedAt - 60_000 } });
  const { ask } = await lendingServer(t, { startedAt, lastAsked: new LastAsked(path.join(kept, "asked.json")) });

  const { body } = await ask("GET", "/feed/operators/list");

  assert.deepEqual(body.writers.map(({ key, reconnecting }: ShownWriter) => [key, reconnecting]), [[WRITING, true], [SHARED, false]]);
});

test("when a machine asked for work is saved as one JSON object of times", (t) => {
  const file = path.join(dataDirWith(t), "asked.json");
  const asked = new LastAsked(file);

  asked.note(WRITING, 1_800_000_000_123);

  assert.equal(fs.readFileSync(file, "utf8"), `{"${WRITING}":1800000000123}`);
});

test("a list whose writers' record can't be read says something went wrong, and the log names the address without its query", async (t) => {
  const { ask, logged } = await lendingServer(t, { files: { "lane-operators.json": "{ cut" } });

  const { status, body } = await ask("GET", `/feed/operators/list?wallet=${WALLET}`);

  assert.deepEqual([status, body], [500, { error: "server", message: "Something went wrong here. Try again in a moment." }]);
  assert.match(logged.at(-1) ?? "", /^GET \/feed\/operators\/list failed: SyntaxError/);
  assert.equal(logged.join().includes(WALLET), false);
});

test("a list of who is let in that can't be read is said in the server's log, and the first machines stand in", async (t) => {
  const { ask, logged } = await lendingServer(t, { files: { "lane-invited.json": "{ cut" } });

  const { status } = await ask("GET", "/feed/operators/list");

  assert.equal(status, 200);
  assert.match(logged.join(), /lane-invited\.json can't be read/);
});

test("links that can't be read leave the machines joining off the list, and the log says so", async (t) => {
  const { ask, logged } = await lendingServer(t, { files: { ...KEPT_BY_THE_NODE, "lane-links.json": "[]" } });

  const { status, body } = await ask("GET", "/feed/operators/list");

  assert.deepEqual([status, body.pending, body.writers.length], [200, [], 2]);
  assert.deepEqual(logged, [
    "operators: which machines that check are linked can't be read (lane-links.json isn't a list of links)",
    "operators: the machines joining can't be read (lane-links.json isn't a list of links)",
  ]);
});

for (const [what, key, state] of [["the node lists", WRITING, "invited"], ["that asked to join", ASKED, "waiting"], ["whose request is over two weeks old", GONE, "unknown"], ["nobody knows", address(), "unknown"]]) {
  test(`a machine ${what} is told it is ${state}`, async (t) => {
    const { ask, costs } = await lendingServer(t);

    const { status, body } = await ask("GET", `/feed/operators/status?key=${key}`);

    assert.deepEqual([status, body, costs], [200, { state }, [[CALLER, 2]]]);
  });
}

for (const query of ["", "?key=", "?key=nope", `?key=nope&key=${WRITING}`, `?Key=${WRITING}`, `?key=${WRITING}%20`, `?key=${WRITING}0`]) {
  test(`a status asked with ${JSON.stringify(query.replace(WRITING, "ADDRESS"))} isn't a machine's address, and still costs two calls`, async (t) => {
    const { ask, costs } = await lendingServer(t);

    const { status, body } = await ask("GET", `/feed/operators/status${query}`);

    assert.deepEqual([status, body, costs], [400, { error: "key", message: "That isn't a machine's address." }, [[CALLER, 2]]]);
  });
}

test("the first of two keys is the one asked about", async (t) => {
  const { ask } = await lendingServer(t);

  const { body } = await ask("GET", `/feed/operators/status?key=${WRITING}&key=nope`);

  assert.deepEqual(body, { state: "invited" });
});

test("a wallet is given the words to sign, as text and as fields", async (t) => {
  const { post } = await lendingServer(t);

  const { status, body } = await post("link", { wallet: WALLET, machine: LINKED });

  assert.deepEqual([status, Object.keys(body)], [200, ["sign", "signIn"]]);
  assert.ok(Math.abs(Date.parse(body.signIn.issuedAt) - Date.now()) < 60_000);
  assert.deepEqual([body.signIn.address, body.signIn.resources], [WALLET, [`urn:neuron:chain:${CHAIN}`]]);
  assert.ok(body.sign.includes(`\n\nLink machine ${LINKED} to my wallet. `));
});

for (const [what, asked, message] of [
  ["wallet", { machine: LINKED }, "That isn't a Solana wallet address."],
  ["machine", { wallet: WALLET, machine: "x" }, "That isn't a machine's address."],
] as const) {
  test(`words to sign without a real ${what} are refused`, async (t) => {
    const { post } = await lendingServer(t);

    const { status, body } = await post("link", asked);

    assert.deepEqual([status, body], [400, { error: "address", message }]);
  });
}

test("a wallet sees its own machines and where each stands", async (t) => {
  const { lending, mine, costs } = await lendingServer(t);

  await lending.passing();
  const { status, body } = await mine();

  assert.deepEqual([status, body, costs], [200, { machines: [{ key: WRITING, status: "working", written: 120, wrong: 1, software: null, old: false }, { key: LINKED, status: "waiting for its card check", written: 0, wrong: 0, software: null, old: false }] }, [[CALLER, 2]]]);
});

test("machines that can't be read are answered in plain words", async (t) => {
  const { mine } = await lendingServer(t, { files: { "lane-links.json": "{ cut" } });

  const unread = await mine();

  assert.deepEqual([unread.status, unread.body], [500, { error: "read", message: "The machines couldn't be listed just now." }]);
});

test("closed lending and a chain that takes no requests say so for free", async (t) => {
  const { ask, costs } = await served(t);
  const lend = { error: "lend", message: "Lending a graphics card isn't open here." };

  const answers = [];
  for (const name of ["link", "mine", "sign-in", "sign-out"]) answers.push(await ask("POST", `/feed/operators/${name}`, { body: "{}" }));
  answers.push(await ask("GET", "/feed/operators/status"));

  assert.deepEqual(answers.map(({ status, body }) => [status, body]), [[404, lend], [404, lend], [404, lend], [404, lend], [404, { error: "lane", message: "This chain doesn't take requests to join." }]]);
  assert.deepEqual(costs, []);
});

test("a viewer past the allowance is told so at every lending address", async (t) => {
  const { ask } = await lendingServer(t, { allowed: () => false });

  for (const [method, at] of [["POST", "link"], ["POST", "mine"], ["POST", "sign-in"], ["POST", "sign-out"], ["GET", "status"]] as const) {
    const { status, body } = await ask(method, `/feed/operators/${at}`, method === "POST" ? { body: "{}" } : {});
    assert.deepEqual([status, body], [429, { error: "rate", message: "Too many requests; try again in a few seconds" }], at);
  }
});

test("the gate's word to the node starts with the line the node looks for, and is signed as it is sent", async (t) => {
  const dataDir = dataDirWith(t, KEPT_BY_THE_NODE);
  const key = Keypair.generate();
  const sent: GateCall[] = [];
  const lending = lendingOn(dataDir, { key, now: () => 1_800_000_000_999, fetch: async (url, init) => ({ ok: sent.push([url, init]) > 0, status: 200 }) });

  await lending.push("http://node:1");

  const [call] = sent;
  assert.ok(call);
  const [url, { method, headers, body }] = call;
  assert.deepEqual([url, method, body], ["http://node:1/sync/work/gate", "POST", `Neuron Network: the gate says which wallets may lend\n{"v":1,"genesis":"${CHAIN}","at":1800000000,"call":{"passing":["${WALLET}","${OTHER}"]}}`]);
  assert.equal(headers["x-neuron-key"], key.publicKey.toBase58());
  assert.ok(ed25519.verify(Buffer.from(headers["x-neuron-signature"] ?? "", "base64"), Buffer.from(body), key.publicKey.toBytes()));
});
