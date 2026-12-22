"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { Keypair } = require("@solana/web3.js");
const { operatorsRoutes } = require("./index.cjs");

const address = () => Keypair.generate().publicKey.toBase58();
const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${server.address().port}`)));

async function served(t, deps = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-routes-"));
  const asked = [];
  const node = http.createServer((req, res) => {
    asked.push(req.url);
    req.resume();
    req.on("end", () => res.writeHead(200, { "Content-Type": "application/json" }).end("{}"));
  });
  const nodeUrl = await listen(node);
  const operators = operatorsRoutes({ allowed: () => true, nodeUrl: () => nodeUrl, lane: true, lists: { dataDir, first: [], chances: 3 }, startedAt: 0, lastAsked: null, reports: null, lending: null, ...deps });
  const server = http.createServer((req, res) => {
    const url = req.url.split("?")[0];
    if (operators.takes(req.method, url)) return operators.answer(req, res, url);
    return res.writeHead(404).end("not an operators route");
  });
  const url = await listen(server);
  t.after(() => {
    for (const s of [node, server]) {
      s.close();
      s.closeAllConnections();
    }
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  const call = async (method, at, body) => {
    const r = await fetch(url + at, { method, body });
    const text = await r.text();
    return { status: r.status, body: text.startsWith("{") ? JSON.parse(text) : text };
  };
  return { call, asked, dataDir };
}

const openReports = (file) => ({ file, take: async (body) => ({ ok: true, got: body }), list: () => ({ list: [] }), pending: () => [{ key: "a" }] });

test("a server that collects no reports says so on every reports route", async (t) => {
  const { call, asked } = await served(t);
  assert.equal((await call("GET", "/feed/operators")).status, 404);
  assert.equal((await call("POST", "/feed/operators", "{}")).body.error, "closed");
  assert.equal((await call("GET", "/feed/operators/list")).body.error, "closed");
  assert.equal((await call("GET", "/sync/genesis.json")).body.error, "closed");
  assert.deepEqual(asked, []);
});

test("a report is taken, and one too long or not JSON is turned down", async (t) => {
  const { call } = await served(t, { reports: openReports(null) });
  assert.deepEqual(await call("POST", "/feed/operators", '{"a":1}'), { status: 200, body: { ok: true, got: { a: 1 } } });
  assert.equal((await call("POST", "/feed/operators", "x".repeat(8193))).status, 413);
  assert.equal((await call("POST", "/feed/operators", "nope")).status, 400);
});

test("the list holds the checkers, the writers and the machines joining", async (t) => {
  const { call } = await served(t, { reports: openReports(null) });
  const { status, body } = await call("GET", "/feed/operators/list");
  assert.equal(status, 200);
  assert.deepEqual(body, { list: [], writers: [], pending: [{ key: "a" }] });
});

test("a machine asks where it stands, and only a real address is answered", async (t) => {
  const { call } = await served(t);
  assert.equal((await call("GET", "/feed/operators/status?key=zz")).body.error, "key");
  assert.equal((await call("GET", `/feed/operators/status?key=${address()}`)).status, 200);
});

test("a chain without the lane takes no machine's work and no request to join", async (t) => {
  const { call, asked } = await served(t, { lane: false, lists: null });
  assert.equal((await call("POST", "/sync/work/take", "{}")).body.error, "lane");
  assert.equal((await call("GET", `/feed/operators/status?key=${address()}`)).body.error, "lane");
  assert.deepEqual(asked, []);
});

test("one address may ask to join five times an hour", async (t) => {
  const { call } = await served(t);
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await call("POST", "/sync/work/join", "{}")).status);
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429]);
});

test("a download passes only the numbers a request for blocks takes, and nothing outside /sync", async (t) => {
  const { call, asked } = await served(t, { reports: openReports(null) });
  await call("GET", "/sync/blocks?after=3&limit=x&evil=1");
  assert.equal((await call("GET", "/sync/secret")).status, 404);
  assert.equal((await call("GET", "/syncs")).body, "not an operators route");
  assert.deepEqual(asked, ["/sync/blocks?after=3"]);
});

test("a caller past the allowance is turned down before the node is asked", async (t) => {
  const { call, asked } = await served(t, { allowed: () => false, reports: openReports(null) });
  for (const [method, at] of [["GET", "/sync"], ["POST", "/sync/work/take"], ["POST", "/feed/operators"], ["GET", "/feed/operators/list"]]) {
    assert.equal((await call(method, at, method === "POST" ? "{}" : undefined)).status, 429, at);
  }
  assert.deepEqual(asked, []);
});

test("an error nobody expected answers with an empty 500 and keeps the server up", async (t) => {
  const reports = { ...openReports(null), take: async () => { throw new Error("boom"); } };
  const { call } = await served(t, { reports });
  assert.deepEqual(await call("POST", "/feed/operators", "{}"), { status: 500, body: "" });
  assert.equal((await call("GET", "/feed/operators/list")).status, 200);
});
