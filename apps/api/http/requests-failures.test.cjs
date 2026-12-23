"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { guarded } = require("./requests.cjs");

async function serving(t, handle) {
  const said = [];
  const server = http.createServer(guarded(handle, (m) => said.push(m)));
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return { url: `http://127.0.0.1:${server.address().port}/x`, said };
}

const ANSWER = { error: "server", message: "Something went wrong here. Try again in a moment." };

async function answerTo(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
  return { status: r.status, cache: r.headers.get("cache-control"), body: await r.json() };
}

const THROWN = [
  ["a bare string", "the disk is full", /the disk is full/],
  ["nothing at all", undefined, /failed: undefined$/],
  ["null", null, /failed: null$/],
];
for (const [what, thrown, logged] of THROWN) {
  test(`a route that throws ${what} still answers with an error that isn't cached`, async (t) => {
    const { url, said } = await serving(t, () => {
      throw thrown;
    });

    assert.deepEqual(await answerTo(url), { status: 500, cache: "no-store", body: ANSWER });
    assert.match(said[0], logged);
  });
}
