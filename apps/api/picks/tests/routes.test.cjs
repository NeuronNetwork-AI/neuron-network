"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { createApi, logOf } = require("../../contract/index.ts");
const { picksRoutes } = require("../index.ts");
const { PicksAnswers } = require("../schemas.ts");
const { PickError } = require("../refusals.ts");

const NOT_PICKS = "That isn't a set of picks this page made. Send it again.";
const answering = (seen = []) => ({
  deal: (body, client) => { seen.push(["deal", body, client]); return { sheet: "s" }; },
  prepare: (body) => { seen.push(["prepare", body]); return { sign: "text" }; },
  submit: (body) => { seen.push(["submit", body]); return { ok: true }; },
});
const failing = (error) => ({ ...answering(), deal: () => { throw error; } });

async function served(t, deps = {}) {
  const costs = [];
  const api = createApi({ features: [picksRoutes({ allowed: (client, calls) => costs.push([client, calls]) > 0, file: null, picks: null, ...deps })], log: () => {} });
  await api.ready();
  const server = http.createServer((req, res) => {
    api.answer(req, res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const call = async (method, at, body) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}${at}`, { method, body, headers: { "x-real-ip": "9.9.9.9" } });
    const text = await r.text();
    if (r.status !== 200 && text) (method === "GET" ? logOf("Picks").response : PicksAnswers)[r.status].parse(JSON.parse(text));
    return { status: r.status, headers: r.headers, body: r.headers.get("content-type") === "application/json" ? JSON.parse(text) : text };
  };
  const post = async (body) => {
    const r = await call("POST", "/feed/picks", body);
    return [r.status, r.body];
  };
  return { call, post, costs };
}

function logFile(t, text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-picks-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "picks.jsonl");
  fs.writeFileSync(file, text);
  return file;
}

test("a post goes to the step its body asks for, and costs five calls", async (t) => {
  const seen = [];
  const { post, costs } = await served(t, { picks: answering(seen) });
  assert.deepEqual(await post('{"wallet":"w"}'), [200, { sheet: "s" }]);
  assert.deepEqual(await post('{"wallet":"w","picks":[]}'), [200, { sign: "text" }]);
  assert.deepEqual(await post('{"picks":[],"signature":""}'), [200, { ok: true }]);
  assert.deepEqual(seen, [["deal", { wallet: "w" }, "9.9.9.9"], ["prepare", { wallet: "w", picks: [] }], ["submit", { picks: [], signature: "" }]]);
  assert.deepEqual(costs, [["9.9.9.9", 5], ["9.9.9.9", 5], ["9.9.9.9", 5]]);
});

test("a post is turned down for free when picks are closed", async (t) => {
  const { post, costs } = await served(t);
  assert.deepEqual(await post("{}"), [404, { error: "closed", message: "Picks aren't open right now." }]);
  assert.deepEqual(costs, []);
});

test("a caller past the allowance is turned down before any step runs", async (t) => {
  const seen = [];
  const { post } = await served(t, { allowed: () => false, picks: answering(seen) });
  assert.deepEqual(await post("{}"), [429, { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds." }]);
  assert.deepEqual(seen, []);
});

test("a post holds one JSON object of at most 4,096 bytes", async (t) => {
  const { post } = await served(t, { picks: answering() });
  const sized = (bytes) => JSON.stringify({ wallet: "x".repeat(bytes - '{"wallet":""}'.length) });
  assert.equal((await post(sized(4096)))[0], 200);
  assert.deepEqual(await post(sized(4097)), [413, { error: "size", message: NOT_PICKS }]);
  assert.deepEqual(await post("nope"), [400, { error: "body", message: NOT_PICKS }]);
  assert.deepEqual(await post("[]"), [400, { error: "body", message: NOT_PICKS }]);
});

test("a reader is told why their picks were turned down, and when to come back", async (t) => {
  const { post } = await served(t, { picks: failing(new PickError("day", { message: "Tomorrow.", retryIn: 60 })) });
  assert.deepEqual(await post("{}"), [429, { error: "day", message: "Tomorrow.", retryIn: 60 }]);
});

test("an error nobody expected says something went wrong, and keeps the server up", async (t) => {
  const { post } = await served(t, { picks: failing(new Error("boom")) });
  assert.deepEqual(await post("{}"), [500, { error: "server", message: "Something went wrong here. Try again in a moment." }]);
  assert.deepEqual(await post('{"picks":[]}'), [200, { sign: "text" }]);
});

test("anyone can read the log from any byte for ten calls, even while picks are closed", async (t) => {
  const { call, costs } = await served(t, { file: logFile(t, '{"a":1}\n{"b":2}\n') });
  const whole = await call("GET", "/feed/picks");
  assert.deepEqual([whole.status, whole.body, whole.headers.get("x-picks-next"), whole.headers.get("x-picks-size")], [200, '{"a":1}\n{"b":2}\n', "16", "16"]);
  assert.equal((await call("GET", "/feed/picks?from=8")).body, '{"b":2}\n');
  assert.deepEqual(costs, [["9.9.9.9", 10], ["9.9.9.9", 10]]);
});

test("a caller past the allowance isn't sent the log", async (t) => {
  const { call } = await served(t, { allowed: () => false, file: logFile(t, "{}\n") });
  assert.deepEqual([(await call("GET", "/feed/picks")).status, (await call("GET", "/feed/picks")).body.error], [429, "rate"]);
});

test("a server where nobody has sent picks says so", async (t) => {
  const { call, costs } = await served(t);
  const { status, body } = await call("GET", "/feed/picks");
  assert.deepEqual([status, body], [404, { error: "none", message: "No picks have been sent here." }]);
  assert.deepEqual(costs, []);
});

test("only a GET or a POST of exactly /feed/picks is taken", async (t) => {
  const { call } = await served(t, { picks: answering() });
  for (const [method, at] of [["GET", "/feed/picks/"], ["GET", "/feed/picksx"], ["POST", "/feed/picks/x"], ["PUT", "/feed/picks"], ["DELETE", "/feed/picks"], ["OPTIONS", "/feed/picks"]]) {
    const { status, body } = await call(method, at);
    assert.deepEqual([status, body], [404, ""], `${method} ${at}`);
  }
});

test("a log that can't be read answers that something went wrong", { timeout: 10_000 }, async (t) => {
  const { call } = await served(t, { file: path.dirname(logFile(t, "")) });

  const { status, body } = await call("GET", "/feed/picks");

  assert.deepEqual([status, body.error], [500, "server"]);
});

test("a read from past the end of the log is refused", async (t) => {
  const { call } = await served(t, { file: logFile(t, "{}\n") });

  const { status, body } = await call("GET", "/feed/picks?from=9");

  assert.deepEqual([status, body.error], [416, "range"]);
});
