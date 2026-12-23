"use strict";

process.env.PORT = "0";

const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { Keypair } = require("@solana/web3.js");
const { serveFeed } = require("../server.cjs");
const { Holders } = require("../wallet-gate/index.ts");

const LIMIT = { timeout: 20_000 };
const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";
const OUR_PAGE = "http://localhost:4173";
const CLOSED = { error: "closed", message: "No model here is kept for holders right now." };

async function served(t, features) {
  const node = "http://127.0.0.1:9";
  const server = serveFeed(() => ({}), () => ({ status: "ok" }), { url: () => node, node: () => ({ connection: {} }), info: () => ({}) }, features);
  if (!server.listening) await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return (method, { at = "/feed/holder", body, origin = OUR_PAGE } = {}) => fetch(`http://127.0.0.1:${server.address().port}${at}`, { method, body, headers: { origin } });
}

const openGate = () => ({ chats: { passes: new Holders({ chain: () => CHAIN, balance: async () => 5n }) } });

for (const [what, features] of [["open", openGate()], ["closed", {}]]) {
  test(`a page that asks first whether it may send a sign-in is told so while the gate is ${what}`, LIMIT, async (t) => {
    const call = await served(t, features);

    const answer = await call("OPTIONS");

    const headers = ["access-control-allow-origin", "access-control-allow-methods", "access-control-allow-headers", "access-control-max-age"].map((name) => answer.headers.get(name));
    assert.deepEqual([answer.status, await answer.text(), ...headers], [204, "", OUR_PAGE, "POST", "Content-Type", "600"]);
  });
}

test("the page may read a sign-in's answer and its refusal, and another site's page may not", LIMIT, async (t) => {
  const call = await served(t, openGate());
  const asked = JSON.stringify({ wallet: Keypair.generate().publicKey.toBase58() });

  for (const [body, status] of [[asked, 200], ["{", 400]]) {
    const ours = await call("POST", { body });
    const other = await call("POST", { body, origin: "https://other.page" });
    assert.deepEqual([ours, other].map((r) => [r.status, r.headers.get("access-control-allow-origin")]), [[status, OUR_PAGE], [status, null]]);
  }
});

test("a server with no readers' conversations, or with no model kept for holders, says the gate is closed", LIMIT, async (t) => {
  for (const features of [{}, { chats: null }, { chats: { passes: null } }]) {
    const call = await served(t, features);

    const answer = await call("POST", { body: "{}" });

    assert.deepEqual([answer.status, await answer.json()], [404, CLOSED]);
  }
});

test("the server takes a sign-in only at its exact address, and only by POST", LIMIT, async (t) => {
  const call = await served(t, openGate());

  for (const [method, at] of [["GET", "/feed/holder"], ["PUT", "/feed/holder"], ["DELETE", "/feed/holder"], ["POST", "/feed/holder/"], ["POST", "/feed/hold%65r"], ["OPTIONS", "/feed/holder/"]]) {
    const answer = await call(method, { at });
    assert.deepEqual([answer.status, await answer.text()], [404, ""], `${method} ${at}`);
  }
});
