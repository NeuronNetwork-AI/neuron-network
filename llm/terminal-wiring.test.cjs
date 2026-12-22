"use strict";

const { test, mock, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");

const LIMIT = { timeout: 20_000 };
const WALLET = "7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot";
const NOW = Date.now();
process.env.PORT = "0";
mock.method(Date, "now", () => NOW);
const { serveFeed, moveToChain } = require("./terminal.cjs");
const { HolderError } = require("../apps/terminal/access/index.cjs");

const FEATURES = {
  asks: { prepare: () => ({ from: "asks" }) },
  picks: { deal: () => ({ from: "picks" }) },
  profiles: { get: () => ({ from: "profiles" }) },
  chats: {
    info: () => ({ from: "chats" }),
    passes: { prepare: () => "access" },
    send: async (chat, text) => {
      if (text === "gated") throw new HolderError("pass", 401, "Sign in first.");
      if (text === "broken") throw new Error("a detail nobody outside should read");
      return { from: "chats" };
    },
  },
  reports: { take: async () => ({ from: "reports" }) },
  models: async () => ({ from: "models" }),
  lending: { prepareLink: () => ({ from: "lending" }) },
  privateDesk: { info: () => ({}), ask: async () => ({ from: "private" }) },
};

let server;
let url;
before(async () => {
  const node = "http://127.0.0.1:9";
  server = serveFeed(() => ({}), () => ({ status: "ok" }), { url: () => node, node: () => ({ connection: {} }), info: () => ({}) }, FEATURES);
  if (!server.listening) await once(server, "listening");
  url = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  server.closeAllConnections();
});

const get = (at, viewer) => fetch(url + at, { headers: { "x-real-ip": viewer } });
const post = (at, viewer, body = {}) => fetch(url + at, { method: "POST", headers: { "x-real-ip": viewer }, body: JSON.stringify(body) });

const REACHED = [
  ["asks", (viewer) => post("/feed/ask", viewer)],
  ["picks", (viewer) => post("/feed/picks", viewer)],
  ["profiles", (viewer) => get(`/feed/profile?wallet=${WALLET}`, viewer)],
  ["chats", (viewer) => post("/feed/chat", viewer, { text: "hello" })],
  ["reports", (viewer) => post("/feed/operators", viewer)],
  ["models", (viewer) => get("/feed/models", viewer)],
  ["lending", (viewer) => get("/feed/operators/link", viewer)],
  ["private", (viewer) => post("/feed/private", viewer, { text: "hello" })],
];
for (const [name, call] of REACHED) {
  test(`the server's ${name} answer at their own address`, LIMIT, async () => {
    const answer = await call(`reached-${name}`);
    assert.deepEqual([answer.status, (await answer.json()).from], [200, name]);
  });
}

test("a sign-in reaches the wallet gate that the conversations use", LIMIT, async () => {
  const answer = await post("/feed/holder", "signing-in");
  assert.deepEqual([answer.status, await answer.json()], [200, { sign: "access" }]);
});

test("the wallet gate's refusal of a message is told to the reader, and a fault is not", LIMIT, async () => {
  const refused = await post("/feed/chat", "gated", { text: "gated" });
  assert.deepEqual([refused.status, await refused.json()], [401, { error: "pass", message: "Sign in first." }]);
  const broken = await post("/feed/chat", "gated", { text: "broken" });
  assert.deepEqual([broken.status, await broken.text()], [500, ""]);
});

test("on a new chain, picks, profiles and operators' reports all move to it, and the ones switched off are left out", () => {
  const moved = [];
  const follower = (name) => ({ reset: (chain) => moved.push([name, chain]) });
  moveToChain({ picks: follower("picks"), profiles: follower("profiles"), reports: follower("reports") }, "chain two");
  moveToChain({ picks: null, profiles: null, reports: null }, "chain three");
  assert.deepEqual(moved, [["picks", "chain two"], ["profiles", "chain two"], ["reports", "chain two"]]);
});

const LIMITED = [
  ["the wallet gate", (viewer) => post("/feed/holder", viewer)],
  ["the chain's window", (viewer) => post("/rpc", viewer, { jsonrpc: "2.0", id: 1, method: "getSlot" })],
  ...REACHED.filter(([name]) => name !== "asks"),
];
for (const [name, call] of LIMITED) {
  test(`a viewer who used up the allowance on picks is turned away by ${name} too`, LIMIT, async () => {
    const viewer = `spent-${name}`;
    for (let i = 0; i < 60; i++) assert.equal((await post("/feed/picks", viewer)).status, 200);
    assert.equal((await call(viewer)).status, 429);
    assert.equal((await call(`fresh-${name}`)).status === 429, false);
  });
}
