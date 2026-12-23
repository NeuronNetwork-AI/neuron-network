"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const { Keypair } = require("@solana/web3.js");
const { modelsRoutes } = require("./index.cjs");

const PIECE_MAX_BYTES = 8 * 1024 * 1024;
const MODEL = Keypair.generate().publicKey.toBase58();
const UPLOAD = `/sync/upload/${MODEL}`;
const LIST = { window: 300, models: [{ id: "tiny" }] };
const NODE_ANSWER = { have: 7 };

async function listening(t, answer) {
  const server = http.createServer(answer);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${server.address().port}`;
}

async function served(t, deps = {}) {
  const asked = [];
  const costs = [];
  const nodeUrl = await listening(t, async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    asked.push({ method: req.method, url: req.url, body, headers: req.headers });
    res.writeHead(202, { "Content-Type": "application/json" }).end(JSON.stringify(NODE_ANSWER));
  });
  const models = modelsRoutes({ allowed: (client, calls) => costs.push(calls) > 0, nodeUrl: () => nodeUrl, lane: true, list: async () => LIST, ...deps });
  const url = await listening(t, (req, res) => {
    const at = req.url.split("?")[0];
    if (models.takes(req.method, at)) return models.answer(req, res, at);
    return res.writeHead(404).end("not a models route");
  });
  const call = (method, at, { body, headers } = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request(url + at, { method, headers }, async (res) => {
        let text = "";
        for await (const c of res) text += c;
        req.destroy();
        resolve({ status: res.statusCode, body: text.startsWith("{") ? JSON.parse(text) : text, cache: res.headers["cache-control"] });
      });
      req.on("error", reject);
      req.end(body);
    });
  return { call, asked, costs };
}

const piece = (body) => ({ body, headers: { "content-length": Buffer.byteLength(body) } });

const ROUTES = [
  { method: "GET", at: "/feed/models", cost: 2, status: 200, answer: LIST, closed: "closed" },
  { method: "GET", at: UPLOAD, cost: 5, status: 202, answer: NODE_ANSWER, closed: "lane" },
  { method: "POST", at: `${UPLOAD}?at=0`, sent: piece("piece"), cost: 5, status: 202, answer: NODE_ANSWER, closed: "lane" },
];

for (const { method, at, sent, cost, status, answer, closed } of ROUTES) {
  const name = `${method} ${at.replace(MODEL, "<model>").split("?")[0]}`;

  test(`${name} answers when open, costs ${cost}, and is never cached`, async (t) => {
    const { call, costs } = await served(t);
    assert.deepEqual(await call(method, at, sent), { status, body: answer, cache: "no-store" });
    assert.deepEqual(costs, [cost]);
  });

  test(`${name} says when it is closed, at no cost`, async (t) => {
    const { call, costs, asked } = await served(t, { lane: false, list: null });
    const shut = await call(method, at, sent);
    assert.deepEqual([shut.status, shut.body.error, costs, asked], [404, closed, [], []]);
  });

  test(`${name} is turned away past the allowance, and the node isn't asked`, async (t) => {
    const { call, asked } = await served(t, { allowed: () => false });
    const over = await call(method, at, sent);
    assert.deepEqual([over.status, over.body.error, asked], [429, "rate", []]);
  });
}

test("a list the node didn't answer for is an error the page can tell", async (t) => {
  const { call } = await served(t, { list: () => Promise.reject(new Error("no answer")) });
  const answer = await call("GET", "/feed/models");
  assert.deepEqual([answer.status, answer.body.error], [502, "node"]);
});

test("the list and a model's upload stand apart: one can be open without the other", async (t) => {
  const noLane = await served(t, { lane: false });
  assert.equal((await noLane.call("GET", "/feed/models")).status, 200);
  const noList = await served(t, { list: null });
  assert.equal((await noList.call("GET", UPLOAD)).status, 202);
});

test("a piece goes to the node with its place, its length and its signature, and nothing else of the sender's", async (t) => {
  const { call, asked } = await served(t);
  await call("POST", `${UPLOAD}?at=70&more=1`, { body: "abc", headers: { "content-length": 3, "x-neuron-sha256": "hash", "x-neuron-signature": "signed", "x-real-ip": "10.0.0.1" } });
  const [{ method, url, body, headers }] = asked;
  assert.deepEqual([method, url, body], ["POST", `${UPLOAD}?at=70`, "abc"]);
  assert.deepEqual([headers["content-length"], headers["x-neuron-sha256"], headers["x-neuron-signature"], headers["x-real-ip"]], ["3", "hash", "signed", undefined]);
});

const REFUSED_PIECES = [
  ["that doesn't say where it goes", "", 1, 400, "query"],
  ["with a place that isn't a number", "?at=-1", 1, 400, "query"],
  ["with nothing in it", "?at=0", 0, 413, "size"],
  ["one byte over 8 MB", "?at=0", PIECE_MAX_BYTES + 1, 413, "size"],
];
for (const [what, at, bytes, status, error] of REFUSED_PIECES) {
  test(`a piece ${what} never reaches the node`, async (t) => {
    const { call, asked } = await served(t);
    const refused = await call("POST", UPLOAD + at, piece("x".repeat(bytes)));
    assert.deepEqual([refused.status, refused.body.error, asked], [status, error, []]);
  });
}

test("a piece of exactly 8 MB is passed on", async (t) => {
  const { call, asked } = await served(t);
  assert.equal((await call("POST", `${UPLOAD}?at=0`, piece("x".repeat(PIECE_MAX_BYTES)))).status, 202);
  assert.equal(asked[0].body.length, PIECE_MAX_BYTES);
});

test("other methods, and addresses that name no model, are left to others", () => {
  const { takes } = modelsRoutes({});
  const others = [["POST", "/feed/models"], ["HEAD", "/feed/models"], ["GET", "/feed/models/"], ["PUT", UPLOAD], ["DELETE", UPLOAD], ["GET", "/sync/upload/"], ["GET", "/sync/upload/short"], ["GET", `${UPLOAD}/x`], ["GET", "/sync/blocks"]];
  for (const [method, url] of others) assert.equal(takes(method, url), false, `${method} ${url}`);
});
