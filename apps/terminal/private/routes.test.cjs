"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const { privateRoutes } = require("./index.cjs");
const { PrivateError } = require("./desk.cjs");

const CLOSED = { error: "closed", message: "Private answers aren't open here." };
const RECEIPT = { id: "a".repeat(64), model: "M", machines: ["x", "y"], at: "2026-12-22T10:00:00.000Z" };

const answering = (seen = []) => ({
  info: () => ({ textMax: 500, maxNew: 192 }),
  ask: async (asked) => (seen.push(asked), { reply: "hello", receipt: { id: RECEIPT.id } }),
  check: async (asked) => (seen.push(asked), { match: true }),
  receipt: (id) => (id === RECEIPT.id ? RECEIPT : null),
});

async function served(t, desk, allowed = () => true) {
  const costs = [];
  const logged = [];
  const routes = privateRoutes({ allowed: (client, calls) => (costs.push([client, calls]), allowed()), desk, log: (m) => logged.push(m) });
  const server = http.createServer((req, res) => {
    const url = req.url.split("?")[0];
    return routes.takes(req.method, url) ? routes.answer(req, res, url) : res.writeHead(404).end("not a private route");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, at, body) => {
    const r = await fetch(base + at, { method, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body), headers: { "x-real-ip": "9.9.9.9" } });
    const text = await r.text();
    return [r.status, text ? JSON.parse(text) : null];
  };
  return { call, costs, logged };
}

test("where private answers are off, every route says so", async (t) => {
  const s = await served(t, null);
  for (const [method, at] of [["GET", "/feed/private"], ["POST", "/feed/private"], ["POST", "/feed/private/check"], ["GET", "/feed/private/receipt?id=x"]]) {
    assert.deepEqual(await s.call(method, at, method === "POST" ? {} : undefined), [404, CLOSED], at);
  }
});

test("the page learns that private answers are open, for one call", async (t) => {
  const s = await served(t, answering());
  assert.deepEqual(await s.call("GET", "/feed/private"), [200, { open: true, textMax: 500, maxNew: 192 }]);
  assert.deepEqual(s.costs, [["9.9.9.9", 1]]);
});

test("a question goes to the desk with who asked, and its answer comes back to them, for two calls", async (t) => {
  const seen = [];
  const s = await served(t, answering(seen));
  assert.deepEqual(await s.call("POST", "/feed/private", { text: "Hi", model: "small" }), [200, { reply: "hello", receipt: { id: RECEIPT.id } }]);
  assert.deepEqual(seen, [{ model: "small", text: "Hi", client: "9.9.9.9" }]);
  assert.deepEqual(s.costs, [["9.9.9.9", 2]]);
});

test("a check goes to the desk as the receipt, the salt, the question, the answer and its tokens", async (t) => {
  const seen = [];
  const s = await served(t, answering(seen));
  const shown = { receipt: RECEIPT.id, salt: "b".repeat(64), prompt: "Hi", answer: "hello", tokens: [1, 2] };
  assert.deepEqual(await s.call("POST", "/feed/private/check", shown), [200, { match: true }]);
  assert.deepEqual(seen, [{ id: RECEIPT.id, salt: "b".repeat(64), prompt: "Hi", answer: "hello", tokens: [1, 2] }]);
});

test("a receipt can be read by its id, and one never given can't", async (t) => {
  const s = await served(t, answering());
  assert.deepEqual(await s.call("GET", `/feed/private/receipt?id=${RECEIPT.id}`), [200, RECEIPT]);
  assert.equal((await s.call("GET", "/feed/private/receipt?id=nothing"))[0], 404);
});

test("the desk's refusal reaches the page as it said it", async (t) => {
  const s = await served(t, { ...answering(), ask: async () => { throw new PrivateError("machines", 503, "Fewer than two.", 60); } });
  assert.deepEqual(await s.call("POST", "/feed/private", { text: "Hi" }), [503, { error: "machines", message: "Fewer than two.", retryIn: 60 }]);
});

test("a fault is answered with no reason, and the log hears only that it happened", async (t) => {
  const s = await served(t, { ...answering(), ask: async () => { throw new TypeError("the question was: my secret"); } });
  const [status, body] = await s.call("POST", "/feed/private", { text: "my secret" });
  assert.deepEqual([status, body], [500, null]);
  assert.deepEqual(s.logged, ["private: a request failed (TypeError)"]);
});

test("a body that isn't a message, or is too long, is refused before the desk hears of it", async (t) => {
  const seen = [];
  const s = await served(t, answering(seen));
  assert.equal((await s.call("POST", "/feed/private", "not json"))[0], 400);
  assert.equal((await s.call("POST", "/feed/private", { text: "a".repeat(5000) }))[0], 413);
  assert.equal(seen.length, 0);
});

test("a reader over their allowance is slowed on every route", async (t) => {
  const s = await served(t, answering(), () => false);
  for (const [method, at] of [["GET", "/feed/private"], ["POST", "/feed/private"], ["POST", "/feed/private/check"], ["GET", "/feed/private/receipt?id=x"]]) {
    assert.equal((await s.call(method, at, method === "POST" ? {} : undefined))[0], 429, at);
  }
});
