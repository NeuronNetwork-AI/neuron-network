"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const { once } = require("node:events");
const { Keypair } = require("@solana/web3.js");
const { createApi } = require("../contract/index.ts");
const { isUpload, modelsRoutes } = require("./index.ts");
const { ListAnswers, PieceAnswers, UploadAnswers } = require("./schemas.ts");

const PIECE_MAX_BYTES = 8 * 1024 * 1024;
const ANSWER_MS = 20_000;
const MODEL = Keypair.generate().publicKey.toBase58();
const UPLOAD = `/sync/upload/${MODEL}`;
const LIST = { window: 300, models: [{ id: "tiny", name: "Tiny", line: "The smallest.", address: MODEL, hosts: 1, bytes: 5 }] };
const NODE_ANSWER = { have: 7 };
const TOO_MANY = { error: "rate", message: "Too many requests; try again in a few seconds" };
const NOT_OPEN = { error: "closed", message: "The terminal isn't open right now." };
const NO_LANE = { error: "lane", message: "This chain doesn't have the model lane." };
const NODE_SILENT = { error: "node", message: "The node didn't answer; try again in a moment." };
const NODE_DOWN = { error: "down", message: "The chain isn't answering right now" };
const NO_PLACE = { error: "query", message: "Say where the piece goes: ?at=<offset>." };
const WRONG_SIZE = { error: "size", message: "A piece is 1 to 8388608 bytes, and says how long it is." };
const FAILED = { error: "server", message: "Something went wrong here. Try again in a moment." };

async function listening(t, answer) {
  const server = http.createServer(answer);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${server.address().port}`;
}

const answeredBy = (asked) => async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  asked.push({ method: req.method, url: req.url, body: Buffer.concat(chunks).toString(), headers: req.headers });
  res.writeHead(202, { "Content-Type": "application/json" }).end(JSON.stringify(NODE_ANSWER));
};

async function served(t, { node, ...deps } = {}) {
  const asked = [];
  const costs = [];
  const said = [];
  const nodeUrl = typeof node === "string" ? node : await listening(t, node ?? answeredBy(asked));
  const parts = { allowed: (client, calls) => costs.push(calls) > 0, nodeUrl: () => nodeUrl, lane: true, list: async () => LIST, ...deps };
  const api = createApi({ features: [modelsRoutes(parts)], log: (line) => said.push(line) });
  await api.ready();
  const url = await listening(t, (req, res) => api.answer(req, res));
  const open = (method, at, headers, agent) => http.request(url + at, { method, headers, agent, signal: AbortSignal.timeout(ANSWER_MS) });
  const call = async (method, at, { body, headers, agent } = {}) => {
    const req = open(method, at, headers, agent);
    const sent = once(req, "finish");
    const answer = once(req, "response");
    req.end(body);
    const [res] = await answer;
    let text = "";
    for await (const c of res) text += c;
    await sent;
    return { status: res.statusCode, body: text.startsWith("{") ? JSON.parse(text) : text, type: res.headers["content-type"], cache: res.headers["cache-control"], reused: req.reusedSocket };
  };
  return { open, call, asked, costs, said };
}

const piece = (body) => ({ body, headers: { "content-length": Buffer.byteLength(body) } });
const PIECE = piece("piece");
const PIECE_AT = `${UPLOAD}?at=0`;

const ROUTES = [
  { method: "GET", at: "/feed/models", cost: 2, status: 200, answer: LIST, closed: NOT_OPEN, answers: ListAnswers },
  { method: "GET", at: UPLOAD, cost: 5, status: 202, answer: NODE_ANSWER, closed: NO_LANE, answers: UploadAnswers },
  { method: "POST", at: PIECE_AT, sent: PIECE, cost: 5, status: 202, answer: NODE_ANSWER, closed: NO_LANE, answers: PieceAnswers },
];

for (const { method, at, sent, cost, status, answer, closed, answers } of ROUTES) {
  const name = `${method} ${at.replace(MODEL, "<model>").split("?")[0]}`;

  test(`${name} answers when open, costs ${cost}, and is never cached`, async (t) => {
    const { call, costs } = await served(t);
    const { status: got, body, cache, type } = await call(method, at, sent);
    assert.deepEqual([got, body, cache, type], [status, answer, "no-store", "application/json"]);
    assert.deepEqual(costs, [cost]);
  });

  test(`${name} says when it is closed, at no cost`, async (t) => {
    const { call, costs, asked } = await served(t, { lane: false, list: null });
    const shut = await call(method, at, sent);
    assert.deepEqual([shut.status, answers[404].parse(shut.body), shut.cache, costs, asked], [404, closed, "no-store", [], []]);
  });

  test(`${name} is turned away past the allowance, and the node isn't asked`, async (t) => {
    const { call, asked } = await served(t, { allowed: () => false });
    const over = await call(method, at, sent);
    assert.deepEqual([over.status, answers[429].parse(over.body), asked], [429, TOO_MANY, []]);
  });
}

test("the viewer's own address is the one counted", async (t) => {
  const counted = [];
  const { call } = await served(t, { allowed: (client) => counted.push(client) > 0 });
  const headers = { "x-real-ip": "10.0.0.1" };
  await call("GET", "/feed/models", { headers });
  await call("GET", UPLOAD, { headers });
  assert.deepEqual(counted, ["10.0.0.1", "10.0.0.1"]);
});

test("a list the node didn't answer for is an error the page can tell", async (t) => {
  const { call, said } = await served(t, { list: () => Promise.reject(new Error("no answer")) });
  const answer = await call("GET", "/feed/models");
  assert.deepEqual([answer.status, ListAnswers[502].parse(answer.body), said], [502, NODE_SILENT, []]);
});

test("the list and a model's upload stand apart: one can be open without the other", async (t) => {
  const noLane = await served(t, { lane: false });
  assert.equal((await noLane.call("GET", "/feed/models")).status, 200);
  const noList = await served(t, { list: null });
  assert.equal((await noList.call("GET", UPLOAD)).status, 202);
});

test("asking how far a file is passes on the model's address, and nothing else of the asker's", async (t) => {
  const { call, asked } = await served(t);
  await call("GET", `${UPLOAD}?at=70&token=x`, { headers: { "x-neuron-sha256": "hash", "x-neuron-signature": "signed", "x-real-ip": "10.0.0.1" } });
  const [{ method, url, headers }] = asked;
  assert.deepEqual([method, url, Object.keys(headers).sort()], ["GET", UPLOAD, ["connection", "host"]]);
});

test("a piece goes to the node with its place, its length and its signature, and nothing else of the sender's", async (t) => {
  const { call, asked } = await served(t);
  await call("POST", `${UPLOAD}?at=70&more=1`, { body: "abc", headers: { "content-length": 3, "content-type": "application/octet-stream", "x-neuron-sha256": "hash", "x-neuron-signature": "signed", "x-real-ip": "10.0.0.1" } });
  const [{ method, url, body, headers }] = asked;
  assert.deepEqual([method, url, body], ["POST", `${UPLOAD}?at=70`, "abc"]);
  assert.deepEqual([headers["content-length"], headers["x-neuron-sha256"], headers["x-neuron-signature"]], ["3", "hash", "signed"]);
  assert.deepEqual(Object.keys(headers).sort(), ["connection", "content-length", "host", "x-neuron-sha256", "x-neuron-signature"]);
});

const PLACES = [["0", "0"], ["007", "007"], ["999999999999999", "999999999999999"], ["%37", "7"], ["1&at=2", "1"]];
for (const [asked, passed] of PLACES) {
  test(`a piece for ?at=${asked} goes to ${passed}`, async (t) => {
    const node = await served(t);
    assert.equal((await node.call("POST", `${UPLOAD}?at=${asked}`, PIECE)).status, 202);
    assert.equal(node.asked[0].url, `${UPLOAD}?at=${passed}`);
  });
}

const TOO_BIG = piece("x".repeat(PIECE_MAX_BYTES + 1));
const REFUSED_PIECES = [
  ["that doesn't say where it goes", "", PIECE, 400, NO_PLACE],
  ["with an empty place", "?at=", PIECE, 400, NO_PLACE],
  ["with a place below zero", "?at=-1", PIECE, 400, NO_PLACE],
  ["with a place that isn't whole", "?at=1.5", PIECE, 400, NO_PLACE],
  ["with a place of 16 digits", "?at=1000000000000000", PIECE, 400, NO_PLACE],
  ["with a plus before its place", "?at=+1", PIECE, 400, NO_PLACE],
  ["with nothing in it", "?at=0", piece(""), 413, WRONG_SIZE],
  ["one byte over 8 MB", "?at=0", TOO_BIG, 413, WRONG_SIZE],
  ["that doesn't say how long it is", "?at=0", { body: "piece", headers: { "transfer-encoding": "chunked" } }, 413, WRONG_SIZE],
  ["with neither a place nor a right size", "", TOO_BIG, 400, NO_PLACE],
];
for (const [what, at, sent, status, refusal] of REFUSED_PIECES) {
  test(`a piece ${what} never reaches the node, and still costs 5`, async (t) => {
    const { call, asked, costs } = await served(t);
    const refused = await call("POST", UPLOAD + at, sent);
    assert.deepEqual([refused.status, PieceAnswers[status].parse(refused.body), refused.cache, asked, costs], [status, refusal, "no-store", [], [5]]);
  });
}

test("a piece of exactly 8 MB is passed on", async (t) => {
  const { call, asked } = await served(t);
  assert.equal((await call("POST", PIECE_AT, piece("x".repeat(PIECE_MAX_BYTES)))).status, 202);
  assert.equal(asked[0].body.length, PIECE_MAX_BYTES);
});

for (const [why, deps, at] of [["for its size", {}, PIECE_AT], ["past the allowance", { allowed: () => false }, PIECE_AT], ["without the lane", { lane: false }, PIECE_AT], ["for its place", {}, UPLOAD]]) {
  test(`a piece refused ${why} is taken in to its end, and its connection serves the next request`, async (t) => {
    const { call } = await served(t, deps);
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    t.after(() => agent.destroy());
    assert.ok((await call("POST", at, { ...TOO_BIG, agent })).status >= 400);
    const next = await call("GET", "/feed/models", { agent });
    assert.equal(next.reused, true);
  });
}

test("a piece reaches the node while the rest of it is still on its way", { timeout: 20_000 }, async (t) => {
  let arrived;
  const first = new Promise((resolve) => (arrived = resolve));
  const { open } = await served(t, { node: (req, res) => req.once("data", (chunk) => arrived(chunk.toString())).once("end", () => res.end("{}")) });
  const req = open("POST", PIECE_AT, { "content-length": 10 });
  req.write("early");
  assert.equal(await first, "early");
  const answer = once(req, "response");
  req.end("later");
  const [res] = await answer;
  res.resume();
  assert.equal(res.statusCode, 200);
});

test("a sender that hangs up part way ends the node's request too, and nothing is logged", { timeout: 20_000 }, async (t) => {
  let arrived;
  const begun = new Promise((resolve) => (arrived = resolve));
  const { open, said } = await served(t, { node: (req) => req.on("error", () => {}).once("data", () => arrived({ closed: new Promise((resolve) => req.once("close", resolve)) })) });
  const req = open("POST", PIECE_AT, { "content-length": 10 });
  req.on("error", () => {});
  req.write("half");
  const { closed } = await begun;
  req.destroy();
  await closed;
  assert.deepEqual(said, []);
});

test("the node's own refusal comes back as the node said it, before the piece has all been sent", { timeout: 20_000 }, async (t) => {
  const refusal = { error: "signature", message: "Not signed." };
  const { open } = await served(t, { node: (req, res) => res.writeHead(403, { "Content-Type": "application/json", "Cache-Control": "max-age=9", "X-Node": "1" }).end(JSON.stringify(refusal)) });
  const req = open("POST", PIECE_AT, { "content-length": 10 });
  req.write("half");
  const [res] = await once(req, "response");
  let text = "";
  for await (const c of res) text += c;
  req.end("other");
  await once(req, "close");
  assert.deepEqual([res.statusCode, JSON.parse(text), res.headers["cache-control"], res.headers["x-node"]], [403, refusal, "no-store", undefined]);
});

const BROKEN_NODES = [["that is down", "http://127.0.0.1:1"], ["that cuts off before it answers", (req) => req.once("data", () => req.destroy()).on("error", () => {})]];
for (const [what, node] of BROKEN_NODES) {
  test(`a piece for a node ${what} says the chain isn't answering`, async (t) => {
    const { call, said } = await served(t, { node });
    const answer = await call("POST", PIECE_AT, PIECE);
    assert.deepEqual([answer.status, PieceAnswers[502].parse(answer.body), answer.cache, said], [502, NODE_DOWN, "no-store", []]);
  });
}

for (const { method, at, sent, answers } of ROUTES) {
  test(`${method} ${at.replace(MODEL, "<model>")} says so when something breaks that nobody expected, and logs it without the query`, async (t) => {
    const broken = () => {
      throw new Error("broken");
    };
    const { call, said } = await served(t, { allowed: broken });
    const answer = await call(method, at, sent);
    assert.deepEqual([answer.status, answers[500].parse(answer.body)], [500, FAILED]);
    assert.equal(said.length, 1);
    assert.ok(said[0].startsWith(`${method} ${at.split("?")[0]} failed: Error: broken`), said[0]);
  });
}

const ELSEWHERE = [["PUT", UPLOAD], ["DELETE", UPLOAD], ["HEAD", UPLOAD], ["OPTIONS", UPLOAD], ["GET", `${UPLOAD}/`], ["GET", `${UPLOAD}/x`], ["GET", `/sync/%75pload/${MODEL}`], ["GET", `/x${UPLOAD}`], ["GET", `/sync/uploads/${MODEL}`], ["GET", "/sync/blocks"], ["POST", "/feed/models"], ["HEAD", "/feed/models"], ["GET", "/feed/models/"]];
test("other methods and other addresses are nobody's here, and cost nothing", async (t) => {
  const { call, asked, costs } = await served(t);
  for (const [method, at] of ELSEWHERE) {
    const { status, body } = await call(method, at);
    assert.deepEqual([method, at, status, body], [method, at, 404, ""]);
    assert.equal(isUpload(method, at), false, `${method} ${at}`);
  }
  assert.deepEqual([asked, costs], [[], []]);
});

const NO_MODELS = ["", "short", "1".repeat(31), "1".repeat(45), "0".repeat(40), `%31${MODEL.slice(1)}`, `..%2f${MODEL}`];
for (const name of NO_MODELS) {
  test(`/sync/upload/${name.replace(MODEL.slice(1), "<rest>").replace(MODEL, "<model>")} is no model's, so the server leaves it to operators, and here it never reaches the node`, async (t) => {
    const { call, asked } = await served(t);
    const at = `/sync/upload/${name}`;
    for (const method of ["GET", "POST"]) {
      assert.equal(isUpload(method, at), false);
      const { status, body } = await call(method, `${at}?at=0`, method === "POST" ? PIECE : {});
      assert.deepEqual([status, UploadAnswers[404].parse(body)], [404, { error: "none", message: "There is no such model to send." }]);
    }
    assert.deepEqual(asked, []);
  });
}

test("the server hands over an upload by GET and by POST", () => {
  assert.deepEqual(["GET", "POST"].map((method) => isUpload(method, UPLOAD)), [true, true]);
});
