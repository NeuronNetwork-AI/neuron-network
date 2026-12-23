"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { storyRoutes } = require("./index.cjs");
const { AskError } = require("./asks.cjs");

const LIMIT = { timeout: 20_000 };
const LOGS = [
  { at: "/feed/ask", key: "asks", name: "asks", none: "No questions have been asked here." },
  { at: "/feed/story", key: "story", name: "story", none: "The story has no record here yet." },
  { at: "/feed/pages", key: "pages", name: "pages", none: "No pages of the story have been posted to Solana from here." },
];
const NO_FILES = { asks: null, story: null, pages: null };

const answering = (seen = []) => ({
  prepare: (body, client) => { seen.push(["prepare", body, client]); return { sign: "text" }; },
  submit: (body, client) => { seen.push(["submit", body, client]); return { ok: true }; },
});
const quietFeed = { keepOpen: () => {}, follow: (req, res, hello) => res.writeHead(200).end(JSON.stringify(hello())) };

async function served(t, deps = {}) {
  const costs = [];
  const routes = storyRoutes({ allowed: (client, calls) => costs.push([client, calls]) > 0, files: NO_FILES, asks: null, feed: quietFeed, hello: () => ({ type: "hello" }), ...deps });
  const server = http.createServer((req, res) => {
    const url = req.url.split("?")[0];
    if (routes.takes(req.method, url)) return routes.answer(req, res, url);
    return res.writeHead(404).end("not a story route");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const call = async (method, at, body) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}${at}`, { method, body, headers: { "x-real-ip": "9.9.9.9" } });
    const text = await r.text();
    return { status: r.status, headers: r.headers, body: r.headers.get("content-type") === "application/json" ? JSON.parse(text) : text };
  };
  const said = async (...request) => {
    const r = await call(...request);
    return [r.status, r.body];
  };
  return { call, said, ask: (body) => said("POST", "/feed/ask", body), costs };
}

function logFile(t, text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-story-routes-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "log.jsonl");
  fs.writeFileSync(file, text);
  return file;
}

test("a question goes to the step its body asks for, and costs nothing of the allowance", LIMIT, async (t) => {
  const seen = [];
  const { ask, costs } = await served(t, { allowed: () => false, asks: answering(seen) });
  assert.deepEqual(await ask('{"wallet":"w"}'), [200, { sign: "text" }]);
  assert.deepEqual(await ask('{"message":"m","signature":""}'), [200, { ok: true }]);
  assert.deepEqual(seen, [["prepare", { wallet: "w" }, "9.9.9.9"], ["submit", { message: "m", signature: "" }, "9.9.9.9"]]);
  assert.deepEqual(costs, []);
});

test("while questions are off, a post is told so and the log can still be read", LIMIT, async (t) => {
  const { said, ask } = await served(t, { files: { ...NO_FILES, asks: logFile(t, '{"a":1}\n') } });
  assert.deepEqual(await ask("{}"), [404, { error: "closed", message: "Questions aren't open right now." }]);
  assert.deepEqual(await said("GET", "/feed/ask"), [200, '{"a":1}\n']);
});

test("a question is one JSON object of at most 4,096 bytes", LIMIT, async (t) => {
  const { ask } = await served(t, { asks: answering() });
  const sized = (bytes) => JSON.stringify({ wallet: "x".repeat(bytes - '{"wallet":""}'.length) });
  const NOT_ONE = [400, { error: "body", message: "That isn't a question this page made. Send it again." }];
  assert.equal((await ask(sized(4096)))[0], 200);
  assert.deepEqual(await ask(sized(4097)), [413, { error: "size", message: "That's too long to be a question." }]);
  assert.deepEqual(await ask("nope"), NOT_ONE);
  assert.deepEqual(await ask("[]"), NOT_ONE);
});

test("a reader is told why their question was turned down, and when to ask again", LIMIT, async (t) => {
  const prepare = () => { throw new AskError("wait", "In a minute.", { status: 429, retryIn: 60 }); };
  const { ask } = await served(t, { asks: { ...answering(), prepare } });
  assert.deepEqual(await ask("{}"), [429, { error: "wait", message: "In a minute.", retryIn: 60 }]);
});

test("an error nobody expected answers with an empty 500 and keeps the server up", LIMIT, async (t) => {
  const { ask } = await served(t, { asks: { ...answering(), prepare: () => { throw new Error("boom"); } } });
  assert.deepEqual(await ask("{}"), [500, ""]);
  assert.deepEqual(await ask('{"signature":"s"}'), [200, { ok: true }]);
});

for (const { at, key, name, none } of LOGS) {
  test(`GET ${at} gives the whole lines of its own log from a byte on, for ten calls`, LIMIT, async (t) => {
    const file = logFile(t, '{"a":1}\n{"b":2}\n{"half');
    const { call, said, costs } = await served(t, { files: { ...NO_FILES, [key]: file } });
    const all = await call("GET", at);
    assert.deepEqual([all.status, all.body, all.headers.get(`x-${name}-next`), all.headers.get(`x-${name}-size`)], [200, '{"a":1}\n{"b":2}\n', "16", "22"]);
    assert.deepEqual(await said("GET", `${at}?from=8`), [200, '{"b":2}\n']);
    assert.equal((await said("GET", `${at}?from=23`))[0], 416);
    assert.deepEqual(costs, [["9.9.9.9", 10], ["9.9.9.9", 10], ["9.9.9.9", 10]]);
  });

  test(`GET ${at} says so when there is no log, and when a caller asks too often`, LIMIT, async (t) => {
    const without = await served(t);
    assert.deepEqual(await without.said("GET", at), [404, { error: "none", message: none }]);
    const busy = await served(t, { allowed: () => false, files: { ...NO_FILES, [key]: logFile(t, "{}\n") } });
    assert.deepEqual(await busy.said("GET", at), [429, { error: "rate", message: "Too many requests; try again in a few seconds" }]);
  });
}

test("the feed answers any method with who the story says it is, and the logs only GET", LIMIT, async (t) => {
  const { said, costs } = await served(t);
  for (const method of ["GET", "POST", "DELETE"]) assert.deepEqual(await said(method, "/feed"), [200, '{"type":"hello"}']);
  for (const [method, at] of [["PUT", "/feed/ask"], ["POST", "/feed/story"], ["POST", "/feed/pages"], ["GET", "/feed/"], ["GET", "/feed/asks"]]) {
    assert.deepEqual(await said(method, at), [404, "not a story route"], `${method} ${at}`);
  }
  assert.deepEqual(costs, []);
});
