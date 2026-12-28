import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createApi } from "../../contract/index.ts";
import { allowance } from "../../http/index.ts";
import { explorerRoutes } from "../index.ts";
import type { ExplorerParts } from "../index.ts";
import { askNode } from "../node.ts";
import { Reads } from "../reads.ts";
import { infoOf } from "./chain-parts.ts";

const LOOKUPS = [
  "getAccountInfo", "getBalance", "getBlock", "getBlockHeight", "getBlockTime", "getBlocks", "getBlocksWithLimit",
  "getEpochInfo", "getFirstAvailableBlock", "getGenesisHash", "getHealth", "getMultipleAccounts", "getSignatureStatuses",
  "getSignaturesForAddress", "getSlot", "getTransaction", "getTransactionCount", "getVersion", "getConversation",
  "getLaneModels", "getAnswerProof", "getBlockHeaders",
];
const REFUSED = ["sendTransaction", "requestAirdrop", "simulateTransaction", "getProgramAccounts", "getLatestBlockhash", "isBlockhashValid", "getLaneHosts"];
const BODY_MAX_BYTES = 64 * 1024;
const INFO = infoOf({ program: "p", model: "model", parts: [], cast: [{ session: "story" }], turns: [] });

type Posted = { id: number; method: string };
type Answer = { id: unknown; result?: unknown; error?: { code: number; message: string } };
type Broken = (res: http.ServerResponse, calls: Posted[]) => unknown;
type Given = Partial<ExplorerParts> & { answerOf?: (call: Posted) => object; broken?: Broken | null };

async function listening(t: TestContext, answer: http.RequestListener): Promise<string> {
  const server = http.createServer(answer);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function served(t: TestContext, { answerOf = ({ method }) => ({ result: method }), broken = null, info = () => INFO, ...deps }: Given = {}) {
  const asked: string[] = [];
  const costs: number[] = [];
  const clients: string[] = [];
  const said: string[] = [];
  const nodeUrl = await listening(t, async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const calls: Posted[] = JSON.parse(body);
    if (broken) return broken(res, calls);
    asked.push(...calls.map((c) => c.method));
    return res.end(JSON.stringify(calls.map((c) => ({ jsonrpc: "2.0", id: c.id, ...answerOf(c) })).reverse()));
  });
  const allowed = (client: string, calls: number) => {
    clients.push(client);
    return costs.push(calls) > 0;
  };
  const explorer = new Reads({ ask: askNode(() => nodeUrl), node: () => "node", info, now: Date.now });
  const api = createApi({ features: [explorerRoutes({ allowed, explorer, info, notices: null, log: (m) => said.push(m), ...deps })], log: (m) => said.push(m) });
  await api.ready();
  const url = await listening(t, (req, res) => api.answer(req, res));
  const post = async <Body = Answer>(body: unknown, headers: Record<string, string> = {}) => {
    const r = await fetch(`${url}/rpc`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
    return { status: r.status, body: (await r.json()) as Body, cache: r.headers.get("cache-control") };
  };
  const send = (method: string, at: string, { body = "", headers = {} }: { body?: string; headers?: Record<string, string> } = {}) => new Promise<{ status: number | undefined; headers: http.IncomingHttpHeaders; text: string }>((resolve, reject) => {
    const { hostname, port } = new URL(url);
    http.request({ hostname, port, method, path: at, headers: { "content-length": Buffer.byteLength(body), ...headers } }, async (res) => {
      let text = "";
      for await (const c of res) text += c;
      resolve({ status: res.statusCode, headers: res.headers, text });
    }).on("error", reject).end(body);
  });
  return { url, post, send, asked, costs, clients, said };
}

const call = (method: string, params: unknown[] = [], id: unknown = 1) => ({ jsonrpc: "2.0", id, method, params });
const slots = (count: number) => Array.from({ length: count }, (_, i) => call("getSlot", [i], i));
const notices = (sent: unknown[], answer: () => Promise<object | null> = async () => ({ result: "signature" })): ExplorerParts["notices"] => ({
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
    assert.deepEqual([refused.status, refused.body, asked, costs], [200, refusal(-32601, READ_ONLY, 7), [], [1]]);
  });
}

test("a refused call in a batch leaves the lookups beside it answered, each under its own id", async (t) => {
  const { post, costs } = await served(t);
  const { body } = await post<Answer[]>([call("getSlot", [], "a"), call("requestAirdrop", [], "b"), null, call("getVersion", [], "c")]);
  assert.deepEqual(body.map((a) => [a.id, a.result ?? a.error?.code]), [["a", "getSlot"], ["b", -32601], [null, -32601], ["c", "getVersion"]]);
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

const refusal = (code: number, message: string, id: unknown = null) => ({ jsonrpc: "2.0", id, error: { code, message } });
const TOO_MANY = "Too many requests; try again in a few seconds";
const READ_ONLY = "Method not found: this endpoint is read-only";
const TURNED_AWAY = [
  ["a body one byte over 64 KB", JSON.stringify(call("getSlot")).padEnd(BODY_MAX_BYTES + 1), 413, refusal(-32600, "Request too large")],
  ["a body over 64 KB that isn't JSON", "{".repeat(BODY_MAX_BYTES + 1), 413, refusal(-32600, "Request too large")],
  ["a body that isn't JSON", "{ not json", 400, refusal(-32700, "Parse error")],
  ["an empty body", "", 400, refusal(-32700, "Parse error")],
  ["an empty batch", [], 400, refusal(-32600, "Send 1 to 25 calls at a time")],
  ["a batch of 26 calls", slots(26), 400, refusal(-32600, "Send 1 to 25 calls at a time")],
] as const;
for (const [what, body, status, words] of TURNED_AWAY) {
  test(`${what} is turned away before it costs anything`, async (t) => {
    const { post, asked, costs, said } = await served(t, { allowed: () => false });
    assert.deepEqual(await post(body), { status, body: words, cache: "no-store" });
    assert.deepEqual([asked, costs, said], [[], [], []]);
  });
}

for (const [body, id] of [["null", null], ["7", null], ['"getSlot"', null], ["{}", null], ['[["getSlot"]]', null], ["0", 0], ["false", false], ['""', ""]] as const) {
  test(`${body} is JSON but no call, so it is refused for 1, under the id ${JSON.stringify(id)}`, async (t) => {
    const { post, costs } = await served(t);
    const answer = await post(body);
    assert.deepEqual([answer.status, ([] as unknown[]).concat(answer.body), costs], [200, [refusal(-32601, READ_ONLY, id)], [1]]);
  });
}

test("a call is answered under its id as it came, and under null when it has none", async (t) => {
  const { post } = await served(t);
  const ids = [0, "", { a: [1] }, null, undefined];
  assert.deepEqual((await post<Answer[]>(ids.map((id) => ({ method: "getSlot", id })))).body.map((a) => a.id), [0, "", { a: [1] }, null, null]);
});

test("a call is read as JSON whatever type the caller names, with a query or without", async (t) => {
  const { send } = await served(t);
  for (const type of ["text/plain", "application/x-www-form-urlencoded", "not a type"]) {
    const { status, headers, text } = await send("POST", "/rpc?a=1", { body: JSON.stringify(call("getSlot")), headers: { "content-type": type } });
    assert.deepEqual([status, headers["content-type"], text], [200, "application/json", '{"jsonrpc":"2.0","id":1,"result":"getSlot"}'], type);
  }
});

test("a caller who hangs up halfway costs nothing, and the next one is answered", async (t) => {
  const { url, post, asked, costs, said } = await served(t);
  const { hostname, port } = new URL(url);
  const half = http.request({ hostname, port, method: "POST", path: "/rpc", headers: { "content-length": 500 } });
  half.on("error", () => {});
  await new Promise((resolve) => half.write('{"method":', resolve));
  half.destroy();
  assert.equal((await post(call("getSlot"))).status, 200);
  assert.deepEqual([asked, costs, said.length], [["getSlot"], [1], 1]);
});

test("an error nobody expected says something went wrong, is logged, and keeps the server up", async (t) => {
  let calls = 0;
  const { send, said } = await served(t, { allowed: () => {
    calls += 1;
    if (calls === 1) throw new Error("boom");
    return true;
  } });
  const body = JSON.stringify(call("getSlot"));
  const failed = await send("POST", "/rpc", { body });
  assert.deepEqual([failed.status, JSON.parse(failed.text)], [500, { error: "server", message: "Something went wrong here. Try again in a moment." }]);
  assert.match(said.at(-1) ?? "", /^POST \/rpc failed: Error: boom/);
  assert.equal((await send("POST", "/rpc", { body })).status, 200);
});

test("a body of exactly 64 KB and a batch of 25 calls are answered", async (t) => {
  const { post } = await served(t);
  assert.equal((await post(JSON.stringify(call("getSlot")).padEnd(BODY_MAX_BYTES))).body.result, "getSlot");
  assert.equal((await post<Answer[]>(slots(25))).body.filter((a) => a.result === "getSlot").length, 25);
});

test("params or an id nested more than 100 deep are refused, cost their call, and never reach the log or the node", async (t) => {
  const { url, asked, said } = await served(t, { allowed: allowance({ now: () => 0 }) });
  const nested = (depth: number) => "[".repeat(depth) + "]".repeat(depth);
  const posted = async (id: number | string, params: string) => (await fetch(`${url}/rpc`, { method: "POST", body: `{"id":${id},"method":"getSlot","params":${params}}` })).status;

  assert.deepEqual([await posted(1, nested(100)), await posted(nested(100), "[]")], [200, 200]);
  assert.deepEqual([await posted(1, nested(101)), await posted(nested(101), "[]")], [400, 400]);
  assert.deepEqual([await posted(1, nested(9_000)), await posted(nested(9_000), "[]")], [400, 400]);
  assert.equal(await posted(1, `{"a":${nested(100)}}`), 400);
  const more: number[] = [];
  for (let i = 0; i < 300; i++) more.push(await posted(1, nested(9_000)));

  assert.deepEqual([more[0], more.at(-1)], [400, 429]);
  assert.deepEqual(asked, ["getSlot", "getSlot"]);
  assert.deepEqual(said, ["rpc: viewers told apart by socket"]);
});

test("one call nested too deeply refuses the whole batch, wherever it stands, and each call in it is counted", async (t) => {
  const { url, asked, costs, said } = await served(t);
  const deep = `{"id":2,"method":"getSlot","params":${"[".repeat(101)}${"]".repeat(101)}}`;
  const plain = JSON.stringify(call("getSlot"));

  for (const batch of [[plain, deep], [deep, plain]]) {
    const r = await fetch(`${url}/rpc`, { method: "POST", body: `[${batch}]` });
    assert.deepEqual([r.status, await r.json()], [400, refusal(-32600, "The call is nested too deeply")]);
  }

  assert.deepEqual([costs, asked, said], [[2, 2], [], ["rpc: viewers told apart by socket"]]);
});

test("past the allowance a lookup and a notice are turned away, and nothing is asked or sent", async (t) => {
  const sent: unknown[] = [];
  const { post, asked } = await served(t, { allowed: () => false, notices: notices(sent) });
  for (const [method, id] of [["getSlot", null], ["sendTransaction", "mine"]] as const) {
    assert.deepEqual(await post(call(method, [], "mine")), { status: 429, body: refusal(429, TOO_MANY, id), cache: "no-store" }, method);
  }
  assert.deepEqual([asked, sent], [[], []]);
});

const SILENT = { jsonrpc: "2.0", id: null, error: { code: -32000, message: "The chain isn't answering right now" } };
const BROKEN_NODES: [string, Broken][] = [
  ["cuts off before it answers", (res) => res.destroy()],
  ["cuts off halfway through its answer", (res) => { res.writeHead(200, { "content-length": 99 }).write('[{"id":0,'); setImmediate(() => res.destroy()); }],
  ["answers with something that isn't JSON", (res) => res.writeHead(502).end("<h1>Bad gateway</h1>")],
];
for (const [what, broken] of BROKEN_NODES) {
  test(`a node that ${what} is told apart from a refusal`, async (t) => {
    const { post, costs } = await served(t, { broken });
    assert.deepEqual(await post(call("getSlot", [], "mine")), { status: 502, body: SILENT, cache: "no-store" });
    assert.deepEqual(costs, [1]);
  });
}

test("a call the node leaves out of its answer says so, and the calls beside it are answered", async (t) => {
  const { post } = await served(t, { broken: (res, calls) => res.end(JSON.stringify(calls.slice(1).map((c) => ({ id: c.id, result: c.method })))) });
  assert.deepEqual((await post<Answer[]>([call("getSlot", [], "a"), call("getVersion", [], "b")])).body, [
    { jsonrpc: "2.0", id: "a", error: { code: -32603, message: "No answer" } },
    { jsonrpc: "2.0", id: "b", result: "getVersion" },
  ]);
});

test("an account's largest number reaches the reader as the node gave it", async (t) => {
  const { send } = await served(t, { broken: (res, calls) => res.end(`[{"id":${calls[0]?.id},"result":{"rentEpoch":18446744073709551615}}]`) });
  assert.equal((await send("POST", "/rpc", { body: JSON.stringify(call("getAccountInfo", ["a"])) })).text, '{"jsonrpc":"2.0","id":1,"result":{"rentEpoch":18446744073709551615}}');
});

test("where models can be added, a notice by itself is sent on for 10 calls", async (t) => {
  const sent: unknown[] = [];
  const { post, costs } = await served(t, { notices: notices(sent) });
  assert.deepEqual((await post(call("sendTransaction", ["wire"], "n"))).body, { jsonrpc: "2.0", id: "n", result: "signature" });
  assert.deepEqual([sent, costs], [[["wire"]], [10]]);
});

test("where models can be added, what signing a notice needs passes, and a notice in a batch doesn't", async (t) => {
  const sent: unknown[] = [];
  const { post } = await served(t, { notices: notices(sent) });
  const { body } = await post<Answer[]>([call("getLatestBlockhash"), call("sendTransaction", ["wire"])]);
  assert.deepEqual([body[0]?.result, body[1]?.error?.code, sent], ["getLatestBlockhash", -32601, []]);
});

test("a notice in a batch isn't sent, even first or by itself", async (t) => {
  const sent: unknown[] = [];
  const { post } = await served(t, { notices: notices(sent) });

  const alone = await post<Answer[]>([call("sendTransaction", ["wire"])]);
  const first = await post<Answer[]>([call("sendTransaction", ["wire"]), call("getSlot")]);

  assert.deepEqual([alone.body[0]?.error?.code, first.body[0]?.error?.code, first.body[1]?.result, sent], [-32601, -32601, "getSlot", []]);
});

test("a transaction that isn't a notice gets the window's own refusal, and still costs 10", async (t) => {
  const { post, costs } = await served(t, { notices: notices([], async () => null) });
  assert.deepEqual((await post(call("sendTransaction", ["wire"], "n"))).body, { jsonrpc: "2.0", id: "n", error: { code: -32601, message: "Method not found: this endpoint is read-only" } });
  assert.deepEqual(costs, [10]);
});

test("a notice the node gives no answer to says the chain isn't answering", async (t) => {
  const { post } = await served(t, { notices: notices([], () => Promise.reject(new Error("no answer"))) });
  const silent = await post(call("sendTransaction", ["wire"], "n"));
  assert.deepEqual([silent.status, silent.body], [200, { ...SILENT, id: "n" }]);
});

test("a viewer is counted by the address the site passes on, and the log says once how", async (t) => {
  const { post, clients, said } = await served(t);
  await post(call("getSlot"), { "x-real-ip": "10.0.0.1", "x-forwarded-for": "10.0.0.2" });
  await post(call("getSlot"), { "x-forwarded-for": "10.0.0.3, 10.0.0.4" });
  assert.deepEqual(clients, ["10.0.0.1", "10.0.0.3"]);
  assert.deepEqual(said, ["rpc: viewers told apart by x-real-ip"]);
});

test("a server that can't say what runs here answers the standard 500, which nothing keeps", async (t) => {
  const { send } = await served(t, { info: () => { throw new Error("the chain is starting"); } });
  for (const method of ["GET", "PUT"]) {
    const { status, headers, text } = await send(method, "/rpc/info");
    assert.deepEqual([status, headers["cache-control"], JSON.parse(text).error], [500, "no-store", "server"], method);
  }
});

test("the log says so when viewers are told apart by the second header only", async (t) => {
  const { post, said } = await served(t);
  await post(call("getSlot"), { "x-forwarded-for": "10.0.0.3" });
  assert.deepEqual(said, ["rpc: viewers told apart by x-forwarded-for"]);
});

test("a viewer the site passes no address on for is counted by the connection, and the log says so", async (t) => {
  const { post, clients, said } = await served(t);
  await post(call("getSlot"));
  assert.deepEqual([clients, said], [["127.0.0.1"], ["rpc: viewers told apart by socket"]]);
});

for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
  test(`${method} /rpc/info says what runs here, at no cost`, async (t) => {
    const { url, costs } = await served(t);
    const r = await fetch(`${url}/rpc/info`, { method });
    assert.deepEqual([r.status, r.headers.get("content-type"), r.headers.get("cache-control"), await r.json(), costs], [200, "application/json", "no-cache", INFO, []]);
  });
}

for (const method of ["PROPFIND", "PURGE", "TRACE", "QUERY"]) {
  test(`${method}, which few servers take, gets what runs here too`, async (t) => {
    const { send } = await served(t);
    const { status, text } = await send(method, "/rpc/info");
    assert.deepEqual([status, text], [200, JSON.stringify(INFO)]);
  });
}

test("HEAD /rpc/info answers without a body", async (t) => {
  const { send } = await served(t);
  const { status, headers, text } = await send("HEAD", "/rpc/info");
  assert.deepEqual([status, headers["content-type"], headers["cache-control"], text], [200, "application/json", "no-cache", ""]);
});

test("what is sent to /rpc/info is never read, however long or broken", async (t) => {
  const { send } = await served(t);
  for (const body of ["{ not json", "x".repeat(BODY_MAX_BYTES * 2)]) {
    const { status, text } = await send("PUT", "/rpc/info?a=1", { body });
    assert.deepEqual([status, text], [200, JSON.stringify(INFO)]);
  }
});

test("other methods and addresses are left to others", async (t) => {
  const { send, asked, costs } = await served(t);
  const others = [["GET", "/rpc"], ["PUT", "/rpc"], ["OPTIONS", "/rpc"], ["POST", "/rpc/"], ["POST", "/RPC"], ["POST", "/%72pc"], ["POST", "/rpc#a"], ["POST", "http://a.page/rpc"], ["GET", "/rpc/info/"], ["GET", "/rpc/inf%6f"], ["GET", "/feed"]] as const;
  for (const [method, at] of others) {
    const { status, text } = await send(method, at, { body: JSON.stringify(call("getSlot")) });
    assert.deepEqual([status, text], [404, ""], `${method} ${at}`);
  }
  assert.deepEqual([asked, costs], [[], []]);
});
