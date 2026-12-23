"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const { explorerRoutes } = require("./index.cjs");

const LOOKUPS = [
  "getAccountInfo", "getBalance", "getBlock", "getBlockHeight", "getBlockTime", "getBlocks", "getBlocksWithLimit",
  "getEpochInfo", "getFirstAvailableBlock", "getGenesisHash", "getHealth", "getMultipleAccounts", "getSignatureStatuses",
  "getSignaturesForAddress", "getSlot", "getTransaction", "getTransactionCount", "getVersion", "getConversation",
  "getLaneModels", "getAnswerProof", "getBlockHeaders",
];
const REFUSED = ["sendTransaction", "requestAirdrop", "simulateTransaction", "getProgramAccounts", "getLatestBlockhash", "isBlockhashValid", "getLaneHosts"];
const BODY_MAX_BYTES = 64 * 1024;
const INFO = { program: "p" };

async function listening(t, answer) {
  const server = http.createServer(answer);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${server.address().port}`;
}

async function served(t, { answerOf = ({ method }) => ({ result: method }), down = false, info = () => INFO, ...deps } = {}) {
  const asked = [];
  const costs = [];
  const clients = [];
  const said = [];
  const nodeUrl = await listening(t, async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    if (down) return res.destroy();
    const calls = JSON.parse(body);
    asked.push(...calls.map((c) => c.method));
    return res.end(JSON.stringify(calls.map((c) => ({ jsonrpc: "2.0", id: c.id, ...answerOf(c) })).reverse()));
  });
  const allowed = (client, calls) => {
    clients.push(client);
    return costs.push(calls) > 0;
  };
  const explorer = explorerRoutes({ allowed, chain: { url: () => nodeUrl, node: () => "node", info }, notices: null, log: (m) => said.push(m), ...deps });
  const url = await listening(t, (req, res) => {
    const at = req.url.split("?")[0];
    if (explorer.takes(req.method, at)) return explorer.answer(req, res, at);
    return res.writeHead(404).end("not an explorer route");
  });
  const post = async (body, headers) => {
    const r = await fetch(`${url}/rpc`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
    return { status: r.status, body: await r.json(), cache: r.headers.get("cache-control") };
  };
  return { url, post, asked, costs, clients, said, explorer };
}

const call = (method, params = [], id = 1) => ({ jsonrpc: "2.0", id, method, params });
const slots = (count) => Array.from({ length: count }, (_, i) => call("getSlot", [i], i));
const notices = (sent, answer = async () => ({ result: "signature" })) => ({
  methods: new Set(["getLatestBlockhash"]),
  send: (params) => {
    sent.push(params);
    return answer();
  },
});

test("POST /rpc answers a lookup under its own id, costs 1, and is never cached", async (t) => {
  const { post, costs } = await served(t);
  assert.deepEqual(await post(call("getSlot", [], "mine")), { status: 200, body: { jsonrpc: "2.0", id: "mine", result: "getSlot" }, cache: "no-store" });
  assert.deepEqual(costs, [1]);
});

for (const method of LOOKUPS) {
  test(`${method} passes through the window`, async (t) => {
    const { post, asked } = await served(t);
    assert.equal((await post(call(method))).body.result, method);
    assert.deepEqual(asked, [method]);
  });
}

for (const method of REFUSED) {
  test(`${method} is refused, never reaches the node, and still costs 1`, async (t) => {
    const { post, asked, costs } = await served(t);
    const refused = await post(call(method, [], 7));
    assert.deepEqual([refused.status, refused.body.id, refused.body.error.code, asked, costs], [200, 7, -32601, [], [1]]);
  });
}

test("a refused call in a batch leaves the lookups beside it answered, each under its own id", async (t) => {
  const { post, costs } = await served(t);
  const { body } = await post([call("getSlot", [], "a"), call("requestAirdrop", [], "b"), null, call("getVersion", [], "c")]);
  assert.deepEqual(body.map((a) => [a.id, a.result ?? a.error.code]), [["a", "getSlot"], ["b", -32601], [null, -32601], ["c", "getVersion"]]);
  assert.deepEqual(costs, [4]);
});

test("an error from the node is given back as it is", async (t) => {
  const error = { code: -32004, message: "Block not available" };
  const { post } = await served(t, { answerOf: () => ({ error }) });
  assert.deepEqual((await post(call("getBlock", [9]))).body, { jsonrpc: "2.0", id: 1, error });
});

test("what the window already holds costs a fifth of a call, rounded up", async (t) => {
  const { post, costs } = await served(t);
  const blocks = Array.from({ length: 11 }, (_, i) => call("getBlock", [i], i));
  await post(blocks);
  await post(blocks);
  assert.deepEqual(costs, [11, 3]);
});

const TURNED_AWAY = [
  ["a body one byte over 64 KB", JSON.stringify(call("getSlot")).padEnd(BODY_MAX_BYTES + 1), 413, -32600],
  ["a body that isn't JSON", "{ not json", 400, -32700],
  ["an empty batch", [], 400, -32600],
  ["a batch of 26 calls", slots(26), 400, -32600],
];
for (const [what, body, status, code] of TURNED_AWAY) {
  test(`${what} is turned away before it costs anything`, async (t) => {
    const { post, asked, costs } = await served(t);
    const away = await post(body);
    assert.deepEqual([away.status, away.body.error.code, asked, costs], [status, code, [], []]);
  });
}

test("a body of exactly 64 KB and a batch of 25 calls are answered", async (t) => {
  const { post } = await served(t);
  assert.equal((await post(JSON.stringify(call("getSlot")).padEnd(BODY_MAX_BYTES))).body.result, "getSlot");
  assert.equal((await post(slots(25))).body.filter((a) => a.result === "getSlot").length, 25);
});

test("past the allowance a lookup and a notice are turned away, and nothing is asked or sent", async (t) => {
  const sent = [];
  const { post, asked } = await served(t, { allowed: () => false, notices: notices(sent) });
  for (const method of ["getSlot", "sendTransaction"]) {
    const over = await post(call(method));
    assert.deepEqual([over.status, over.body.error.code], [429, 429], method);
  }
  assert.deepEqual([asked, sent], [[], []]);
});

test("a node that doesn't answer is told apart from a refusal", async (t) => {
  const { post } = await served(t, { down: true });
  const silent = await post(call("getSlot"));
  assert.deepEqual([silent.status, silent.body.error.code], [502, -32000]);
});

test("where models can be added, a notice by itself is sent on for 10 calls", async (t) => {
  const sent = [];
  const { post, costs } = await served(t, { notices: notices(sent) });
  assert.deepEqual((await post(call("sendTransaction", ["wire"], "n"))).body, { jsonrpc: "2.0", id: "n", result: "signature" });
  assert.deepEqual([sent, costs], [[["wire"]], [10]]);
});

test("where models can be added, what signing a notice needs passes, and a notice in a batch doesn't", async (t) => {
  const sent = [];
  const { post } = await served(t, { notices: notices(sent) });
  const { body } = await post([call("getLatestBlockhash"), call("sendTransaction", ["wire"])]);
  assert.deepEqual([body[0].result, body[1].error.code, sent], ["getLatestBlockhash", -32601, []]);
});

test("a notice the node gives no answer to says the chain isn't answering", async (t) => {
  const { post } = await served(t, { notices: notices([], () => Promise.reject(new Error("no answer"))) });
  const silent = await post(call("sendTransaction", ["wire"]));
  assert.deepEqual([silent.status, silent.body.error.code], [200, -32000]);
});

test("a viewer is counted by the address the site passes on, and the log says once how", async (t) => {
  const { post, clients, said } = await served(t);
  await post(call("getSlot"), { "x-real-ip": "10.0.0.1", "x-forwarded-for": "10.0.0.2" });
  await post(call("getSlot"), { "x-forwarded-for": "10.0.0.3, 10.0.0.4" });
  assert.deepEqual(clients, ["10.0.0.1", "10.0.0.3"]);
  assert.deepEqual(said, ["rpc: viewers told apart by x-real-ip"]);
});

for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
  test(`${method} /rpc/info says what runs here, at no cost`, async (t) => {
    const { url, costs } = await served(t);
    const r = await fetch(`${url}/rpc/info`, { method });
    assert.deepEqual([r.status, r.headers.get("content-type"), r.headers.get("cache-control"), await r.json(), costs], [200, "application/json", "no-cache", INFO, []]);
  });
}

test("what the explorer's first page asks for is read ahead, and health can say it is ready", async (t) => {
  const { explorer, asked } = await served(t, { info: () => ({ model: "model", cast: [{ session: "story" }], turns: [] }), answerOf: ({ method }) => ({ result: method === "getSlot" ? 3 : method === "getMultipleAccounts" ? { value: [] } : [] }) });
  while (!explorer.stats().ready) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual([asked[0], asked.filter((m) => m === "getBlock").length], ["getSlot", 4]);
});

test("other methods and addresses are left to others", async (t) => {
  const { explorer } = await served(t);
  const others = [["GET", "/rpc"], ["PUT", "/rpc"], ["OPTIONS", "/rpc"], ["POST", "/rpc/"], ["GET", "/rpc/info/"], ["GET", "/feed"]];
  for (const [method, url] of others) assert.equal(explorer.takes(method, url), false, `${method} ${url}`);
});
