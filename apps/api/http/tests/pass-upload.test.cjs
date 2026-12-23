"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { pass } = require("../pass.ts");

const EIGHT_MB = 8 * 1024 * 1024;
const NOBODY_LISTENS = "http://127.0.0.1:1";

async function listen(t, handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${server.address().port}`;
}

function upload(t, url) {
  const post = http.request(url, { method: "POST", headers: { "Content-Length": EIGHT_MB } });
  t.after(() => post.destroy());
  const status = new Promise((resolve, reject) => post.on("error", reject).on("response", (r) => resolve(r.resume().statusCode)));
  const sent = new Promise((resolve) => post.on("finish", () => resolve("all of it")));
  post.end(Buffer.alloc(EIGHT_MB));
  return Promise.all([status, sent]);
}

const TURNED_DOWN = [
  ["the node refuses it without reading it", (t) => listen(t, (req, res) => res.writeHead(403).end()), 403],
  ["the node is down", () => NOBODY_LISTENS, 502],
];

for (const [when, startNode, status] of TURNED_DOWN) {
  test(`an upload is answered and can be sent to its end when ${when}`, { timeout: 5000 }, async (t) => {
    const node = await startNode(t);
    const url = await listen(t, (req, res) => pass(req, res, new URL(node), {}));

    assert.deepEqual(await upload(t, url), [status, "all of it"]);
  });
}
