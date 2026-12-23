"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { z } = require("zod");
const { startDriver, skipWithout, CHAT_DRIVER_NEEDS } = require("./driver-start.cjs");

const skip = skipWithout(...CHAT_DRIVER_NEEDS);
let driver;
test.before(async () => {
  if (!skip) driver = await startDriver();
}, { timeout: 40_000 });
test.after(() => driver && driver.stop());

let viewers = 0;
const newViewer = () => `10.0.0.${(viewers += 1)}`;

async function post(body, viewer = newViewer()) {
  const r = await fetch(`${driver.url}/rpc`, { method: "POST", headers: { "content-type": "application/json", "x-real-ip": viewer }, body: typeof body === "string" ? body : JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
const call = (method, params = [], id = 1) => ({ jsonrpc: "2.0", id, method, params });
const slotCalls = (n) => Array.from({ length: n }, (_, i) => call("getSlot", [], i));
const paddedSlotCall = (bytes) => JSON.stringify(call("getSlot")).padEnd(bytes, " ");

for (const method of ["sendTransaction", "requestAirdrop", "simulateTransaction", "getProgramAccounts"]) {
  test(`${method} through the public window is answered method not found`, { skip }, async () => {
    const r = await post(call(method, ["11111111111111111111111111111111", 1], 7));

    assert.equal(r.status, 200);
    assert.equal(r.body.id, 7);
    assert.equal(r.body.error.code, -32601);
    assert.ok(!("result" in r.body));
  });
}

test("a lookup passes through to the chain", { skip }, async () => {
  const info = await (await fetch(`${driver.url}/rpc/info`)).json();

  const r = await post(call("getAccountInfo", [info.model, { encoding: "base64", dataSlice: { offset: 0, length: 0 } }]));

  assert.equal(r.status, 200);
  assert.equal(r.body.result.value.owner, info.program);
});

test("what the live server says runs here is what the written contract says", { skip }, async () => {
  const { paths } = JSON.parse(fs.readFileSync(path.join(__dirname, "../contract/openapi.json"), "utf8"));
  const contract = z.fromJSONSchema(paths["/rpc/info"].get.responses["200"].content["application/json"].schema);

  const info = await (await fetch(`${driver.url}/rpc/info`)).json();

  assert.deepEqual(contract.safeParse(info).error?.issues ?? [], []);
});

test("a refused call in a batch leaves the lookups beside it answered, each under its own id", { skip }, async () => {
  const r = await post([call("getSlot", [], "a"), call("requestAirdrop", ["11111111111111111111111111111111", 1], "b"), call("getVersion", [], "c")]);

  assert.deepEqual(r.body.map((a) => a.id), ["a", "b", "c"]);
  assert.equal(typeof r.body[0].result, "number");
  assert.equal(r.body[1].error.code, -32601);
  assert.equal(typeof r.body[2].result["solana-core"], "string");
});

test("a body of exactly 64 KB is answered", { skip }, async () => {
  const r = await post(paddedSlotCall(65536));

  assert.equal(r.status, 200);
  assert.equal(typeof r.body.result, "number");
});

test("a body one byte over 64 KB is turned away", { skip }, async () => {
  const r = await post(paddedSlotCall(65537));

  assert.equal(r.status, 413);
  assert.equal(r.body.error.message, "Request too large");
});

test("a batch of 25 calls is answered", { skip }, async () => {
  const r = await post(slotCalls(25));

  assert.equal(r.status, 200);
  assert.equal(r.body.filter((a) => typeof a.result === "number").length, 25);
});

test("a batch of 26 calls is turned away whole", { skip }, async () => {
  const r = await post(slotCalls(26));

  assert.equal(r.status, 400);
  assert.equal(r.body.error.code, -32600);
});

test("an empty batch is turned away", { skip }, async () => {
  const r = await post([]);

  assert.equal(r.status, 400);
  assert.equal(r.body.error.code, -32600);
});

test("a body that isn't JSON is a parse error", { skip }, async () => {
  const r = await post("{ not json");

  assert.equal(r.status, 400);
  assert.equal(r.body.error.code, -32700);
});

test("a call that isn't an object is answered method not found", { skip }, async () => {
  const r = await post("null");

  assert.equal(r.status, 200);
  assert.equal(r.body.error.code, -32601);
});

async function thirteenBatchesInOneWindow() {
  const windowNow = () => Math.floor(Date.now() / 10_000);
  for (;;) {
    const viewer = newViewer();
    const startedIn = windowNow();
    const statuses = [];
    for (let i = 0; i < 12; i++) statuses.push((await post(Array(25).fill(call("sendTransaction")), viewer)).status);
    const past = await post(call("sendTransaction"), viewer);
    const other = await post(call("sendTransaction"));
    if (windowNow() === startedIn) return { statuses, past, other };
  }
}

test("one viewer gets 300 calls in ten seconds and the next is turned away, while another viewer is still answered", { skip }, async () => {
  const { statuses, past, other } = await thirteenBatchesInOneWindow();

  assert.deepEqual(statuses, Array(12).fill(200));
  assert.equal(past.status, 429);
  assert.equal(other.status, 200);
});
