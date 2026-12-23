"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const { openExplorer } = require("./index.ts");

const LIMIT = { timeout: 20_000 };
const ROUND_MS = 2_000;

function roundsOf(t) {
  const { setTimeout: realSetTimeout } = globalThis;
  const due = [];
  let wake = () => {};
  t.mock.method(globalThis, "setTimeout", (run, ms, ...rest) => {
    if (ms !== ROUND_MS) return realSetTimeout(run, ms, ...rest);
    due.push(run);
    wake();
    return { unref: () => {} };
  });
  const next = async () => {
    while (!due.length) await new Promise((resolve) => { wake = resolve; });
    return due.shift();
  };
  return { next };
}

async function watching(t, { answers }) {
  const chain = { answers, asked: 0 };
  const node = http.createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const calls = JSON.parse(body);
    chain.asked += calls.filter((c) => c.method === "getSlot").length;
    if (!chain.answers) return res.destroy();
    return res.end(JSON.stringify(calls.map(({ id, method }) => ({ id, result: method === "getSlot" ? 3 : null }))));
  });
  await new Promise((resolve) => node.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    node.close();
    node.closeAllConnections();
  });
  const url = `http://127.0.0.1:${node.address().port}`;
  const explorer = openExplorer({ url: () => url, node: () => "node", info: () => ({ model: "model", cast: [{ session: "story" }], turns: [] }) });
  return { chain, explorer };
}

test("the first page is read ahead at once, and again two seconds after each round", LIMIT, async (t) => {
  const { next } = roundsOf(t);
  const { chain } = await watching(t, { answers: true });

  const second = await next();
  assert.equal(chain.asked, 1);
  second();
  await next();

  assert.equal(chain.asked, 2);
});

test("a node that doesn't answer yet is asked again on the next round, and then the page is ready", LIMIT, async (t) => {
  const { next } = roundsOf(t);
  const { chain, explorer } = await watching(t, { answers: false });

  const second = await next();
  assert.equal(explorer.stats().ready, false);
  chain.answers = true;
  second();
  await next();

  assert.equal(explorer.stats().ready, true);
});
