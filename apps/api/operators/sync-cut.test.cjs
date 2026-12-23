"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { proxySync } = require("./sync.cjs");
const { failsUntilFixed } = require("../../../tests/fails-until-fixed.cjs");

const LIMIT = { timeout: 10_000 };
const SNAPSHOT = "/sync/snapshot/12";
const CLOSES_WITHIN_MS = 1500;

async function listening(t, answer) {
  const server = http.createServer(answer);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${server.address().port}`;
}

const siteBefore = (t, nodeUrl) => listening(t, (req, res) => proxySync(req, res, { nodeUrl: () => nodeUrl, allowed: () => true }));

function cutPartWay(req, res) {
  res.writeHead(200, { "content-length": "1000" });
  res.write("the first part", () => setTimeout(() => res.destroy(), 50));
}

function download(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let got = "";
      const gaveUp = setTimeout(() => resolve({ got, ended: "still waiting" }), CLOSES_WITHIN_MS);
      const finish = (ended) => {
        clearTimeout(gaveUp);
        resolve({ got, ended });
      };
      res.on("data", (part) => (got += part));
      res.on("end", () => finish("whole"));
      res.on("error", () => finish("cut"));
    });
    req.on("error", reject);
  });
}

test("a download the node cuts off part way is cut off for the operator too", LIMIT, failsUntilFixed("sync.cjs leaves the operator waiting, and holds one of the four download places, when the node drops the connection part way", async (t) => {
  const site = await siteBefore(t, await listening(t, cutPartWay));

  assert.deepEqual(await download(site + SNAPSHOT), { got: "the first part", ended: "cut" });
}));

test("a node that isn't there is answered as down, in words", LIMIT, async (t) => {
  const site = await siteBefore(t, "http://127.0.0.1:1");

  const answer = await fetch(site + SNAPSHOT);

  assert.deepEqual([answer.status, await answer.json()], [502, { error: "down", message: "The chain isn't answering right now" }]);
});
