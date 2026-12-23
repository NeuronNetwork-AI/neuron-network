"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { Keypair } = require("@solana/web3.js");
const { ed25519 } = require("@noble/curves/ed25519");
const { Server: SocketServer } = require("ws");
const { openGate, NEURON_MINT } = require("../index.ts");
const { coveredBy } = require("../token-accounts.ts");

const WAIT_MS = 10_000;
const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";
const MODELS = [{ id: "small" }, { id: "big", holders: true }];

async function until(what, holds) {
  const from = performance.now();
  while (!holds()) {
    if (performance.now() - from > WAIT_MS) assert.fail(`${what} didn't happen within ${WAIT_MS} ms`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-opening-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function solana(t) {
  const world = { amount: "2000000", usd: 0.0001, connections: 0, mint: NEURON_MINT, followed: [] };
  const server = http.createServer(async (req, res) => {
    res.setHeader("connection", "close");
    let text = "";
    for await (const part of req) text += part;
    if (req.method === "GET") return res.end(JSON.stringify({ [world.mint]: { usdPrice: world.usd, decimals: 6 } }));
    const [owner, { mint }] = JSON.parse(text).params;
    const info = { mint, owner, tokenAmount: { amount: mint === world.mint ? world.amount : "0" } };
    return res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { context: { slot: 7 }, value: [{ pubkey: owner, account: { data: { parsed: { info } } } }] } }));
  });
  const sockets = new SocketServer({ server });
  sockets.on("connection", (socket) => {
    world.connections += 1;
    socket.on("message", (m) => {
      const { id, method, params } = JSON.parse(String(m));
      if (method === "accountSubscribe") world.followed.push(params[0]);
      socket.send(JSON.stringify({ jsonrpc: "2.0", id, result: id }));
      if (method === "slotSubscribe") socket.send(JSON.stringify({ method: "slotNotification", params: { result: { slot: 5 } } }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    for (const socket of sockets.clients) socket.terminate();
    server.close();
    server.closeAllConnections();
  });
  return Object.assign(world, { at: `127.0.0.1:${server.address().port}`, sockets });
}

const twoProviders = (at) => ({ GATE_PROVIDERS: "alpha,beta", GATE_ALPHA_RPC_URL: `http://${at}/a`, GATE_ALPHA_WS_URL: `ws://${at}/a`, GATE_BETA_RPC_URL: `http://${at}/b`, GATE_BETA_WS_URL: `ws://${at}/b` });

async function opened(given = {}) {
  const lines = [];
  const gate = await openGate({ env: {}, accessFile: null, mint: NEURON_MINT, priceUrl: "http://127.0.0.1:9/price", priceHost: "prices.example", stateDir: null, chain: () => CHAIN, models: MODELS, log: (m) => lines.push(m), ...given });
  return { gate, lines };
}

function signIn(holders, wallet = Keypair.generate()) {
  const message = holders.prepare({ wallet: wallet.publicKey.toBase58() });
  return holders.signIn({ message, signature: Buffer.from(ed25519.sign(Buffer.from(message), wallet.secretKey.slice(0, 32))).toString("base64") }, "1.1.1.1");
}

test("with no provider the gated model stays closed to every wallet, and the open one stays open", async () => {
  const { gate, lines } = await opened();

  await assert.rejects(signIn(gate.holders), { code: "lookup", status: 503 });
  assert.deepEqual(MODELS.map(gate.gated), [false, true]);
  assert.deepEqual(lines.slice(0, 2), [
    "wallet gate (closed): the gate needs two different Solana providers (GATE_PROVIDERS), and has 0; no wallet can be checked, so gated models and tools stay closed",
    "wallet gate for wallets holding NEURON (1 for 24 hours after a wallet first signs in, then at least $50 of it, priced by prices.example), no provider, so gated models stay closed; gated: big",
  ]);
});

test("with no access file and no model kept for holders there is no gate to sign in to", async () => {
  const { gate, lines } = await opened({ models: [{ id: "small" }], mint: "not a mint" });

  assert.deepEqual([gate.holders, gate.status(), gate.gated({ id: "small" }), lines], [null, null, false, []]);
});

test("an access file opens the gate even where no model is kept for holders, and gates one when it says so", async (t) => {
  const accessFile = path.join(scratch(t), "access.json");
  fs.writeFileSync(accessFile, "{}");
  fs.utimesSync(accessFile, 1, 1);
  const { gate } = await opened({ models: [{ id: "small" }], accessFile });
  assert.equal(gate.gated({ id: "small" }), false);

  fs.writeFileSync(accessFile, JSON.stringify({ models: { small: "gated" }, tools: { lend: "gated" } }));

  assert.deepEqual([gate.gated({ id: "small" }), gate.access.of("tools", "lend", "free")], [true, "gated"]);
  assert.notEqual(gate.holders, null);
});

test("a mint that isn't an address stops the start, and names itself", async () => {
  await assert.rejects(opened({ mint: "nope" }), /HOLDERS_MINT is a token's mint address on Solana, not nope/);
});

test("a wallet with one NEURON is let in on its test day, and what the gate keeps is in the three files", async (t) => {
  const world = await solana(t);
  const stateDir = scratch(t);
  const { gate, lines } = await opened({ env: { HOLDERS_RPC_URL: `http://${world.at}/` }, priceUrl: `http://${world.at}/price`, stateDir });

  const { pass, wallet } = await signIn(gate.holders);
  await gate.holders.reprice();

  assert.equal(await gate.holders.check(pass), wallet);
  assert.deepEqual(fs.readdirSync(stateDir).sort(), ["holder-locks.json", "holder-passes.json", "wallets-seen.txt"]);
  assert.match(fs.readFileSync(path.join(stateDir, "wallets-seen.txt"), "utf8"), new RegExp(`^${wallet} \\d+\n$`));
  assert.equal(gate.status().feed, null);
  assert.match(lines.at(-1), /, polled through holders-rpc; gated: big$/);
});

test("the message to sign names this chain", async () => {
  const { gate } = await opened();

  assert.match(gate.holders.prepare({ wallet: Keypair.generate().publicKey.toBase58() }), new RegExp(`^Chain: ${CHAIN}$`, "m"));
});

test("another token and a setting under its old name are both said when the gate opens", async () => {
  const mint = Keypair.generate().publicKey.toBase58();

  const { lines } = await opened({ mint, env: { HOLDERS_MIN_USD: "20", GATE_TEST_DAY: "off" } });

  assert.deepEqual(lines.slice(1), [
    "wallet gate: HOLDERS_MIN_USD is in use because GATE_MIN_USD isn't set; set GATE_MIN_USD instead",
    `wallet gate for wallets holding the token ${mint} (at least $20 of it, priced by prices.example), no provider, so gated models stay closed; gated: big`,
  ]);
});

test("where another token is set, that token is the one looked up, priced and followed", async (t) => {
  const world = await solana(t);
  world.mint = Keypair.generate().publicKey.toBase58();
  const { gate } = await opened({ env: twoProviders(world.at), priceUrl: `http://${world.at}/price`, mint: world.mint });

  const { pass, wallet } = await signIn(gate.holders);
  await gate.holders.reprice();

  assert.equal(typeof pass, "string");
  assert.equal(gate.status().usdPrice, 0.0001);
  assert.deepEqual([world.followed.length, coveredBy(wallet, world.mint, world.followed)], [4, true]);
});

test("without a test day a wallet under the minimum in dollars is turned away", async (t) => {
  const world = await solana(t);
  const env = { HOLDERS_RPC_URL: `http://${world.at}/`, GATE_TEST_DAY: "off" };
  const { gate } = await opened({ env, priceUrl: `http://${world.at}/price` });

  await assert.rejects(signIn(gate.holders), { code: "none", status: 403 });
  world.amount = "500000000000";
  assert.equal(typeof (await signIn(gate.holders)).pass, "string");
});

test("two providers watch a wallet that signs in, and both connections are told in the health check", async (t) => {
  const world = await solana(t);
  const { gate, lines } = await opened({ env: twoProviders(world.at) });

  await signIn(gate.holders);

  const { feed, watching } = gate.status();
  assert.deepEqual([watching, feed.watched, feed.providers.map((p) => [p.name, p.up])], [true, 1, [["alpha", true], ["beta", true]]]);
  assert.match(lines.at(-1), /, watched through alpha and beta; gated: big$/);
});

test("two connections that close are opened again five seconds later", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const world = await solana(t);
  const { gate, lines } = await opened({ env: twoProviders(world.at) });
  const up = () => gate.status().feed.providers.map((p) => p.up);
  for (const socket of world.sockets.clients) socket.terminate();
  await until("closing both", () => !up().some(Boolean));

  t.mock.timers.tick(4999);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(world.connections, 2);
  t.mock.timers.tick(1);
  await until("opening both again", () => up().every(Boolean));

  assert.equal(world.connections, 4);
  assert.ok(lines.includes("gate: neither Solana provider can be reached; wallets that were passing keep their access"));
});

test("the price is read again as often as the setting says", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const world = await solana(t);
  const { gate } = await opened({ env: { HOLDERS_RPC_URL: `http://${world.at}/`, GATE_PRICE_MINUTES: "3" }, priceUrl: `http://${world.at}/price` });

  t.mock.timers.tick(3 * 60_000 - 1);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(gate.status().usdPrice, null);
  t.mock.timers.tick(1);

  await until("reading the price", () => gate.status().usdPrice === 0.0001);
});

test("a wallet with a pass that sells is said to no longer pass", async (t) => {
  const world = await solana(t);
  const { gate, lines } = await opened({ env: { HOLDERS_RPC_URL: `http://${world.at}/` }, priceUrl: `http://${world.at}/price` });
  const { wallet } = await signIn(gate.holders);

  gate.holders.observe(wallet, 0n, 8);

  assert.equal(lines.at(-1), "gate: a wallet no longer passes");
});
