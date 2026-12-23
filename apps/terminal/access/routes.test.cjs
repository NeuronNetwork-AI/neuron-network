"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const { Keypair } = require("@solana/web3.js");
const { ed25519 } = require("@noble/curves/ed25519");
const { accessRoutes, Holders, HolderError } = require("./index.cjs");

const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";
const NOT_A_SIGN_IN = "That isn't a sign-in this page made. Try again.";

async function served(t, { holders, allowed = () => true }) {
  const costs = [];
  const access = accessRoutes({ allowed: (client, calls) => costs.push([client, calls]) > 0 && allowed(), holders });
  const server = http.createServer((req, res) => {
    const url = req.url.split("?")[0];
    if (access.takes(req.method, url)) return access.answer(req, res, url);
    return res.writeHead(404).end("not an access route");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const call = async (body, { method = "POST", at = "/feed/holder" } = {}) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}${at}`, { method, body: typeof body === "object" ? JSON.stringify(body) : body, headers: { "x-real-ip": "10.0.0.1" } });
    const text = await r.text();
    return { status: r.status, cache: r.headers.get("cache-control"), body: text.startsWith("{") ? JSON.parse(text) : text };
  };
  return { call, costs };
}

const holdersOf = (balance) => new Holders({ chain: () => CHAIN, balance });

function signed(holders, wallet, signer = wallet) {
  const message = holders.prepare({ wallet: wallet.publicKey.toBase58() });
  return { message, signature: Buffer.from(ed25519.sign(Buffer.from(message), signer.secretKey.slice(0, 32))).toString("base64") };
}

test("a holder gets the message to sign, then a pass the gate takes", async (t) => {
  const holders = holdersOf(async () => 5n);
  const { call, costs } = await served(t, { holders });
  const wallet = Keypair.generate();
  const address = wallet.publicKey.toBase58();

  const first = await call({ wallet: address });
  const signature = Buffer.from(ed25519.sign(Buffer.from(first.body.sign), wallet.secretKey.slice(0, 32))).toString("base64");
  const second = await call({ message: first.body.sign, signature });

  assert.deepEqual([first.status, first.cache, second.status, second.body.wallet], [200, "no-store", 200, address]);
  assert.equal(await holders.check(second.body.pass), address);
  assert.deepEqual(costs, [["10.0.0.1", 5], ["10.0.0.1", 5]]);
});

test("a wallet that holds none gets an ordinary answer and no pass", async (t) => {
  const holders = holdersOf(async () => 0n);
  const { call } = await served(t, { holders });

  const answer = await call(signed(holders, Keypair.generate()));

  assert.deepEqual([answer.status, answer.body], [200, { none: true, message: "This wallet doesn't hold any NEURON. The model is open to wallets that do." }]);
  assert.equal(holders.info().passes, 0);
});

test("a message signed by another wallet gets no pass", async (t) => {
  const holders = holdersOf(async () => 5n);
  const { call } = await served(t, { holders });

  const answer = await call(signed(holders, Keypair.generate(), Keypair.generate()));

  assert.deepEqual([answer.status, answer.body.error], [400, "signature"]);
  assert.equal(holders.info().passes, 0);
});

test("a signature that is there but empty is judged as one, not sent back to step one", async (t) => {
  const holders = holdersOf(async () => 5n);
  const { call } = await served(t, { holders });

  const answer = await call({ wallet: Keypair.generate().publicKey.toBase58(), signature: null });

  assert.deepEqual([answer.status, answer.body.error], [400, "message"]);
});

test("a wallet that can't be looked up gets no pass and is told when to try again", async (t) => {
  const holders = holdersOf(async () => Promise.reject(new Error("no answer")));
  const { call } = await served(t, { holders });

  const answer = await call(signed(holders, Keypair.generate()));

  assert.deepEqual([answer.status, answer.body.error, answer.body.retryIn], [503, "lookup", 60]);
  assert.equal(holders.info().passes, 0);
});

test("the eleventh sign-in from one address in ten minutes is refused", async (t) => {
  const holders = holdersOf(async () => 5n);
  const { call } = await served(t, { holders });
  const statuses = [];

  for (let i = 0; i < 11; i++) statuses.push((await call(signed(holders, Keypair.generate()))).status);

  assert.deepEqual(statuses, [...Array(10).fill(200), 429]);
});

test("where nothing is kept for holders the route says so, and costs nothing", async (t) => {
  const { call, costs } = await served(t, { holders: null });

  const answer = await call({});

  assert.deepEqual([answer.status, answer.body], [404, { error: "closed", message: "No model here is kept for holders right now." }]);
  assert.deepEqual(costs, []);
});

test("a viewer past the allowance is refused before the wallet is looked at", async (t) => {
  const { call } = await served(t, { holders: { prepare: () => assert.fail("looked at") }, allowed: () => false });

  const answer = await call({});

  assert.deepEqual([answer.status, answer.body], [429, { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds.", retryIn: 10 }]);
});

const PADDING = JSON.stringify({ wallet: "" }).length;
for (const [what, body, status, error, message] of [
  ["a body that isn't JSON", "{", 400, "body", NOT_A_SIGN_IN],
  ["a list", "[]", 400, "body", NOT_A_SIGN_IN],
  ["a body of 4,096 bytes", { wallet: "x".repeat(4096 - PADDING) }, 400, "wallet", "That isn't a Solana wallet address."],
  ["a body of 4,097 bytes", { wallet: "x".repeat(4097 - PADDING) }, 413, "size", NOT_A_SIGN_IN],
]) {
  test(`${what} is answered ${status} ${error}`, async (t) => {
    const { call } = await served(t, { holders: holdersOf(async () => 5n) });

    const answer = await call(body);

    assert.deepEqual([answer.status, answer.body], [status, { error, message }]);
  });
}

test("an error nobody expected is answered 500 with nothing in it", async (t) => {
  const { call } = await served(t, { holders: { prepare: () => { throw new Error("secret"); } } });

  const answer = await call({});

  assert.deepEqual([answer.status, answer.body], [500, ""]);
});

test("a refusal carries its own status, code and wait", async (t) => {
  const { call } = await served(t, { holders: { prepare: () => { throw new HolderError("busy", 503, "Later.", 7); } } });

  const answer = await call({});

  assert.deepEqual([answer.status, answer.body], [503, { error: "busy", message: "Later.", retryIn: 7 }]);
});

test("only a post to the exact address is taken", async (t) => {
  const { call } = await served(t, { holders: holdersOf(async () => 5n) });

  assert.equal((await call(undefined, { method: "GET" })).body, "not an access route");
  assert.equal((await call("{}", { at: "/feed/holder/" })).body, "not an access route");
  assert.equal((await call("{}", { at: "/feed/holder?x=1" })).status, 400);
});
