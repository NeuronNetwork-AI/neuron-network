"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { openModelList } = require("./index.cjs");

const offered = [
  { id: "tiny", name: "Tiny", line: "The smallest.", at: "A" },
  { id: "big", name: "Big", line: "The largest.", at: "B" },
];
const LIVE = { result: { value: { live: [{ model: "A" }] } } };
const HOSTS = { result: { withinSecs: 300, value: { A: 2 } } };

async function opened(t, { lane = true, hosts = HOSTS, live = LIVE } = {}) {
  const filesDir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-model-files-"));
  fs.writeFileSync(path.join(filesDir, "A.nllm"), "12345");
  const answers = { getLaneModels: live, getLaneHosts: hosts };
  const asked = [];
  const node = http.createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const { method } = JSON.parse(body);
    asked.push(method);
    res.end(JSON.stringify(answers[method]));
  });
  await new Promise((resolve) => node.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    node.close();
    node.closeAllConnections();
    fs.rmSync(filesDir, { recursive: true, force: true });
  });
  const clock = { t: 1_000_000 };
  const list = openModelList({ offered, addressOf: (e) => e.at, nodeUrl: () => `http://127.0.0.1:${node.address().port}`, lane, filesDir, now: () => clock.t });
  return { list, asked, clock, answers };
}

test("the list holds the models live on the chain, with their machines and the size of the node's file", async (t) => {
  const { list } = await opened(t);
  assert.deepEqual(await list(), { window: 300, models: [{ id: "tiny", name: "Tiny", line: "The smallest.", address: "A", hosts: 2, bytes: 5 }] });
});

test("a chain without the lane lists every model and asks the node nothing", async (t) => {
  const { list, asked } = await opened(t, { lane: false });
  const { window, models } = await list();
  assert.deepEqual([window, models.map((m) => [m.id, m.hosts, m.bytes])], [null, [["tiny", null, 5], ["big", null, null]]]);
  assert.deepEqual(asked, []);
});

test("a node that can't count machines still gives the list", async (t) => {
  const { list } = await opened(t, { hosts: { error: { message: "unknown method" } } });
  const { window, models } = await list();
  assert.deepEqual([window, models.map((m) => m.hosts)], [null, [null]]);
});

test("a node that can't say which models are live fails the list, and is asked again at once", async (t) => {
  const { list, answers } = await opened(t, { live: { error: { message: "not ready" } } });
  await assert.rejects(list(), /not ready/);
  answers.getLaneModels = { result: { value: { live: [] } } };
  assert.deepEqual((await list()).models, []);
});

test("the list is kept for five seconds, and asked for again after them", async (t) => {
  const { list, asked, clock } = await opened(t);
  await list();
  clock.t += 5000;
  await list();
  assert.deepEqual(asked, ["getLaneModels", "getLaneHosts"]);
  clock.t += 1;
  await list();
  assert.equal(asked.length, 4);
});
