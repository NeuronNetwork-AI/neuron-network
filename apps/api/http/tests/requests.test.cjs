// node --test apps/api/http/tests/requests.test.cjs
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const http = require("http");
const { guarded, stopTaking, FAILED } = require("../requests.ts");

async function serving(handle) {
  const said = [];
  const server = http.createServer(guarded(handle, (m) => said.push(m)));
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { server, base, said };
}

const ask = async (url) => {
  const r = await fetch(url);
  return { status: r.status, body: await r.text() };
};

function failingRoutes(req, res) {
  const path = req.url.split("?")[0];
  if (path === "/throws") throw new TypeError("a route that isn't there");
  if (path === "/rejects") return Promise.reject(new Error("the node went away"));
  if (path === "/midway") {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.write("half");
    throw new Error("broke after answering began");
  }
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("fine");
  return undefined;
}

test("a route that throws answers with an error, and the server goes on answering", async () => {
  const { server, base, said } = await serving(failingRoutes);
  try {
    const thrown = await ask(`${base}/throws?wallet=hidden`);
    assert.strictEqual(thrown.status, 500);
    assert.deepStrictEqual(JSON.parse(thrown.body), FAILED);
    assert.deepStrictEqual(await ask(`${base}/ok`), { status: 200, body: "fine" });
    assert.strictEqual(said.length, 1);
    assert.match(said[0], /^GET \/throws failed: TypeError: a route that isn't there/);
    assert.ok(!said[0].includes("hidden"), "the query isn't logged");
  } finally {
    server.close();
  }
});

test("a route whose work fails later answers with an error, and the server goes on answering", async () => {
  const { server, base, said } = await serving(failingRoutes);
  try {
    const rejected = await ask(`${base}/rejects`);
    assert.strictEqual(rejected.status, 500);
    assert.deepStrictEqual(JSON.parse(rejected.body), FAILED);
    assert.deepStrictEqual(await ask(`${base}/ok`), { status: 200, body: "fine" });
    assert.match(said[0], /the node went away/);
  } finally {
    server.close();
  }
});

test("a route that fails after its answer began ends only that answer", async () => {
  const { server, base } = await serving(failingRoutes);
  try {
    await assert.rejects(ask(`${base}/midway`));
    assert.deepStrictEqual(await ask(`${base}/ok`), { status: 200, body: "fine" });
  } finally {
    server.close();
  }
});

test("once it stops taking requests, new connections are refused and open streams end", async () => {
  const streams = new Set();
  const { server, base } = await serving((req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(": open\n\n");
    streams.add(res);
    req.on("close", () => streams.delete(res));
  });
  const stream = await fetch(`${base}/feed`);
  const reader = stream.body.getReader();
  await reader.read();
  stopTaking(server, streams);
  let ended = false;
  while (!ended) ended = (await reader.read()).done;
  assert.ok(ended);
  await assert.rejects(fetch(`${base}/feed`));
});
