import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { readerModels } from "../../chat/index.ts";
import { laneModelsAt, openModelList } from "../index.ts";
import { ListAnswers } from "../schemas.ts";

const TINY = { id: "tiny", name: "Tiny", line: "The smallest.", at: "A" };
const MID = { id: "mid", name: "Mid", line: "In the middle.", at: "B" };
const BIG = { id: "big", name: "Big", line: "The largest.", at: "C" };

type Said = { result: unknown } | { error: unknown } | ((res: http.ServerResponse) => unknown);
const live = (...addresses: string[]): Said => ({ result: { value: { live: addresses.map((model) => ({ model, length: null })) } } });
const liveSized = (sizes: Record<string, number | null>): Said => ({ result: { value: { live: Object.entries(sizes).map(([model, length]) => ({ model, length })) } } });
const hosts = (value: Record<string, number>): Said => ({ result: { withinSecs: 300, value } });
const NO_COUNTS = { error: { message: "unknown method" } };

async function nodeWith(t: TestContext, answers: Record<string, Said>) {
  const asked: string[] = [];
  const node = http.createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const { method }: { method: string } = JSON.parse(body);
    asked.push(method);
    const answer = answers[method];
    return typeof answer === "function" ? answer(res) : res.end(JSON.stringify(answer));
  });
  await new Promise<void>((resolve) => node.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    node.close();
    node.closeAllConnections();
  });
  return { url: `http://127.0.0.1:${(node.address() as AddressInfo).port}`, asked };
}

function filesHolding(t: TestContext, files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-model-files-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  return dir;
}

type Given = { offered?: (typeof TINY)[]; lane?: boolean; getLaneModels?: Said; getLaneHosts?: Said; files?: Record<string, string> };
async function opened(t: TestContext, { offered = [TINY, MID, BIG], lane = true, getLaneModels = live("A", "B", "C"), getLaneHosts = hosts({}), files = {} }: Given = {}) {
  const answers = { getLaneModels, getLaneHosts };
  const { url, asked } = await nodeWith(t, answers);
  const clock = { t: 1_000_000 };
  const list = openModelList({ offered, addressOf: (e) => e.at, nodeUrl: () => url, lane, filesDir: filesHolding(t, files), now: () => clock.t });
  return { list, asked, clock, answers };
}

function clockRunsOut(t: TestContext) {
  const waited: number[] = [];
  let latest: AbortController | undefined;
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    waited.push(ms);
    latest = new AbortController();
    return latest.signal;
  });
  return { waited, whenAsked: () => latest?.abort(new DOMException("too late", "TimeoutError")) };
}

test("each live model comes with its name, its line, its address, its machines and the size of its file", async (t) => {
  const { list } = await opened(t, { getLaneModels: live("A", "C"), getLaneHosts: hosts({ A: 2 }), files: { "A.nllm": "12345" } });
  assert.deepEqual(await list(), {
    window: 300,
    models: [
      { id: "tiny", name: "Tiny", line: "The smallest.", address: "A", chat: true, hosts: 2, bytes: 5 },
      { id: "big", name: "Big", line: "The largest.", address: "C", chat: true, hosts: 0, bytes: null },
    ],
  });
});

test("a model's size is the one the chain says, whatever file the server has", async (t) => {
  const { list } = await opened(t, { getLaneModels: liveSized({ A: 7_000_000_000, B: null }), files: { "A.nllm": "12345", "B.nllm": "123" } });
  assert.deepEqual((await list()).models.map((m) => [m.id, m.bytes]), [["tiny", 7_000_000_000], ["mid", 3]]);
});

for (const lane of [true, false]) {
  test(`a server that was given no list of models, ${lane ? "with" : "without"} the lane, answers as the written contract says`, async (t) => {
    const offered = readerModels({ file: undefined, model: "stories260K", name: "stories260K" }).map((e) => ({ ...e, at: "A" }));
    const { list } = await opened(t, { offered, lane, getLaneModels: live("A"), getLaneHosts: NO_COUNTS });
    assert.deepEqual(ListAnswers[200].parse(JSON.parse(JSON.stringify(await list()))), { window: null, models: [{ id: "stories260K", name: "stories260K", line: "", address: "A", chat: true, hosts: null, bytes: null }] });
  });
}

test("a model that is live and not on the list is shown after those on it, under a name made from its address, with its machines and size", async (t) => {
  const address = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
  const { list } = await opened(t, { getLaneModels: liveSized({ [address]: 4096, B: null }), getLaneHosts: hosts({ [address]: 9 }) });
  assert.deepEqual((await list()).models, [
    { id: "mid", name: "Mid", line: "In the middle.", address: "B", chat: true, hosts: 0, bytes: null },
    { id: address, name: "Model 9xQe…VFin", line: "", address, chat: false, hosts: 9, bytes: 4096 },
  ]);
});

test("a model on the list that isn't live isn't shown", async (t) => {
  const { list } = await opened(t, { getLaneModels: live("B") });
  assert.deepEqual((await list()).models.map((m) => m.id), ["mid"]);
});

test("a model no machine hosts is listed with none, not left out", async (t) => {
  const { list } = await opened(t, { offered: [], getLaneModels: live("Q"), getLaneHosts: hosts({}) });
  assert.deepEqual((await list()).models.map((m) => [m.name, m.hosts]), [["Model Q…Q", 0]]);
});

test("with no model live the list is empty", async (t) => {
  const { list } = await opened(t, { getLaneModels: live() });
  assert.deepEqual(await list(), { window: 300, models: [] });
});

test("a chain without the lane lists every model and asks the node nothing", async (t) => {
  const { list, asked } = await opened(t, { lane: false, files: { "A.nllm": "12345" } });
  const { window, models } = await list();
  assert.deepEqual([window, models.map((m) => [m.id, m.hosts, m.bytes])], [null, [["tiny", null, 5], ["mid", null, null], ["big", null, null]]]);
  assert.deepEqual(asked, []);
});

for (const [what, getLaneHosts] of [["says it can't", NO_COUNTS], ["cuts off", (res: http.ServerResponse) => res.destroy()], ["answers something else", (res: http.ServerResponse) => res.end("<h1>")]] as const) {
  test(`a node that ${what} when asked for machines still gives the list, with no count`, async (t) => {
    const { list } = await opened(t, { getLaneHosts });
    const { window, models } = await list();
    assert.deepEqual([window, models.map((m) => m.hosts)], [null, [null, null, null]]);
  });
}

test("a node that can't say which models are live fails the list, and is asked again at once", async (t) => {
  const { list, answers } = await opened(t, { getLaneModels: { error: { message: "not ready" } } });
  await assert.rejects(list(), { message: "not ready" });
  answers.getLaneModels = live();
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

test("a node that never answers is given up on after five seconds", { timeout: 10_000 }, async (t) => {
  const { waited, whenAsked } = clockRunsOut(t);
  const { list } = await opened(t, { getLaneHosts: whenAsked });
  assert.equal((await list()).window, null);
  const { url } = await nodeWith(t, { getLaneModels: whenAsked });
  await assert.rejects(laneModelsAt(url), { name: "TimeoutError" });
  assert.deepEqual(waited, [5000, 5000, 5000]);
});

test("the live models of a chain come as the node gives them", async (t) => {
  const { url } = await nodeWith(t, { getLaneModels: { result: { value: { live: [{ model: "A", fromSlot: 7 }], upcoming: [] } } } });
  assert.deepEqual(await laneModelsAt(url), [{ model: "A", fromSlot: 7 }]);
});
