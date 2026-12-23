"use strict";

process.env.PORT = "0";

const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { serveFeed } = require("../server.cjs");

const MODEL = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const HANDED_ON = [
  { at: "/feed/models", error: "closed" },
  { method: "POST", at: "/feed/holder", error: "closed" },
  { at: "/feed/operators/list", error: "closed" },
  { at: "/feed/operators/link", error: "lend" },
  { at: "/sync/genesis.json", error: "closed" },
  { at: "/sync/upload/short", error: "closed" },
  { at: `/sync/upload/%34${MODEL.slice(1)}`, error: "closed" },
  { at: `/sync/upload/${MODEL}`, error: "lane" },
  { method: "POST", at: `/sync/upload/${MODEL}?at=0`, error: "lane" },
  { at: "/feed/ask", error: "none" },
  { method: "POST", at: "/feed/ask", error: "closed" },
  { at: "/feed/story", error: "none" },
  { at: "/feed/pages", error: "none" },
  { at: "/feed/picks", error: "none" },
  { at: "/feed/profiles", error: "none" },
  { at: "/feed/profile", error: "closed" },
  { at: "/feed/chat", error: "closed" },
  { at: "/feed/chat/events", error: "closed" },
];
const ANY_METHOD = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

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
  for (const { method, at, error } of HANDED_ON) {
    const answer = await fetch(url + at, { method });
    assert.deepEqual([at, answer.status, (await answer.json()).error], [at, 404, error]);
  }
  assert.equal(await (await fetch(`${url}/nothing-here`)).text(), "");
});

test("the chain's window takes calls only by POST, and says what runs here to any method", async (t) => {
  const url = await served(t);
  const batch = await fetch(`${url}/rpc`, { method: "POST", body: "[]" });
  assert.deepEqual([batch.status, (await batch.json()).error.code], [400, -32600]);
  assert.equal((await fetch(`${url}/rpc`)).status, 404);
  for (const method of ANY_METHOD) {
    const info = await fetch(`${url}/rpc/info`, { method });
    assert.deepEqual([method, info.status, await info.json()], [method, 200, {}]);
  }
  const { reads } = await (await fetch(`${url}/feed/health`)).json();
  assert.deepEqual(Object.keys(reads).sort(), ["hits", "kept", "megabytes", "misses", "ready"]);
});

test("the live feed opens for any method", async (t) => {
  const url = await served(t);
  for (const method of ANY_METHOD) {
    const leave = new AbortController();
    const feed = await fetch(`${url}/feed`, { method, signal: leave.signal });
    assert.deepEqual([method, feed.status, feed.headers.get("content-type")], [method, 200, "text/event-stream"]);
    leave.abort();
  }
});
