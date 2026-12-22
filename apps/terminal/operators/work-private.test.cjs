"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { operatorsRoutes } = require("./index.cjs");

const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${server.address().port}`)));

/** The operators' routes in front of a node that keeps what reached it, with `privately` asked first. */
async function served(t, privately) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-private-work-"));
  const reached = [];
  const asked = [];
  const node = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    reached.push({ url: req.url, key: req.headers["x-neuron-key"], signature: req.headers["x-neuron-signature"], body: Buffer.concat(chunks).toString() });
    res.writeHead(200, { "Content-Type": "application/json" }).end('{"from":"node"}');
  });
  const nodeUrl = await listen(node);
  const noted = [];
  const lastAsked = { note: (key) => noted.push(key), last: () => null };
  const operators = operatorsRoutes({ allowed: () => true, nodeUrl: () => nodeUrl, lane: true, lists: { dataDir, first: [], chances: 3 }, startedAt: 0, lastAsked, reports: null, lending: null, privately: async (call) => (asked.push(call), privately(call)) });
  const server = http.createServer((req, res) => {
    const url = req.url.split("?")[0];
    return operators.takes(req.method, url) ? operators.answer(req, res, url) : res.writeHead(404).end();
  });
  const url = await listen(server);
  t.after(() => {
    for (const s of [node, server]) {
      s.close();
      s.closeAllConnections();
    }
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  const KEY = "11111111111111111111111111111111";
  const post = async (at, body) => {
    const r = await fetch(url + at, { method: "POST", body, headers: { "x-neuron-key": KEY, "x-neuron-signature": "c2lnbmVk" } });
    return { status: r.status, text: await r.text() };
  };
  return { post, reached, asked, noted, KEY };
}

test("a call the private side answers is answered by it and never reaches the node", async (t) => {
  const s = await served(t, async ({ route }) => (route === "words" ? { status: 204, body: null } : { status: 200, body: { jobs: [] } }));
  assert.deepEqual(await s.post("/sync/work/take", "a take"), { status: 200, text: '{"jobs":[]}' });
  assert.deepEqual(await s.post("/sync/work/words", "some words"), { status: 204, text: "" });
  assert.equal(s.reached.length, 0);
  assert.deepEqual(s.noted, [s.KEY], "a take it answered still counts as the machine asking for work");
});

test("a call the private side passes on reaches the node as it came, with its key and signature", async (t) => {
  const s = await served(t, async () => null);
  const body = "Neuron Network: answers an operator's machine wrote\n{\"v\":1}";
  assert.deepEqual(await s.post("/sync/work/answers", body), { status: 200, text: '{"from":"node"}' });
  assert.deepEqual(s.reached, [{ url: "/sync/work/answers", key: s.KEY, signature: "c2lnbmVk", body }]);
  assert.deepEqual(s.asked, [{ route: "answers", key: s.KEY, signature: "c2lnbmVk", body }]);
});

test("only the calls a private question travels on are looked at: the others go straight to the node", async (t) => {
  const s = await served(t, async () => ({ status: 418, body: {} }));
  for (const route of ["checked", "invite", "requests", "link", "unblock"]) assert.equal((await s.post(`/sync/work/${route}`, "x")).status, 200, route);
  assert.equal(s.asked.length, 0);
  assert.equal(s.reached.length, 5);
});

test("a call over the node's limit is turned away before anything reads it", async (t) => {
  const s = await served(t, async () => null);
  assert.equal((await s.post("/sync/work/take", "x".repeat(64 * 1024 + 1))).status, 413);
  assert.equal(s.asked.length + s.reached.length, 0);
});
