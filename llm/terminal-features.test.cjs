"use strict";

process.env.PORT = "0";

const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { serveFeed } = require("./terminal.cjs");

const MODEL = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const HANDED_ON = [
  { at: "/feed/models", error: "closed" },
  { at: "/feed/operators/list", error: "closed" },
  { at: "/feed/operators/link", error: "lend" },
  { at: "/sync/genesis.json", error: "closed" },
  { at: "/feed/picks", error: "none" },
];

async function served(t) {
  const node = "http://127.0.0.1:9";
  const server = serveFeed(() => ({}), () => ({ status: "ok" }), { url: () => node, node: () => ({ connection: {} }), info: () => ({}) });
  if (!server.listening) await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${server.address().port}`;
}

test("the server hands each feature its addresses, and keeps a model's upload from operators", async (t) => {
  const url = await served(t);
  for (const { at, error } of HANDED_ON) {
    const answer = await fetch(url + at);
    assert.deepEqual([at, answer.status, (await answer.json()).error], [at, 404, error]);
  }
  assert.equal((await (await fetch(`${url}/sync/upload/${MODEL}`)).json()).error, "lane");
  assert.equal(await (await fetch(`${url}/nothing-here`)).text(), "");
});
