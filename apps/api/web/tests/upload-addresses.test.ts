import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createApi } from "../../contract/index.ts";
import { everyFeature } from "../index.ts";
import type { WebParts } from "../index.ts";

const MODEL = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const NOTHING_HERE = { error: "none", message: "There is nothing here to follow." };
const NOT_OPEN = { error: "closed", message: "This chain isn't open to operators." };
const NO_LANE = { error: "lane", message: "This chain doesn't have the model lane." };
const NO_REPORTS_YET = { file: null, take: () => ({}), list: () => [], pending: () => [] };
const NO_BODY = "";

async function listening(t: TestContext, answer: http.RequestListener): Promise<number> {
  const server = http.createServer(answer);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return (server.address() as AddressInfo).port;
}

async function served(t: TestContext, { lane = true, operators = true } = {}) {
  const passedOn: string[] = [];
  const costs: number[] = [];
  const node = await listening(t, (req, res) => {
    passedOn.push(`${req.method} ${req.url}`);
    req.resume().on("end", () => res.end("{}"));
  });
  const nodeUrl = () => `http://127.0.0.1:${node}`;
  const features = everyFeature({
    allowed: (_client: string, calls: number) => costs.push(calls) > 0,
    explorer: { explorer: { answer: async () => [], cost: () => 0 }, info: () => ({}), notices: null, log: () => {} },
    models: { nodeUrl, lane, list: null },
    picks: { file: null, picks: null },
    operators: { nodeUrl, lane, lists: null, startedAt: 0, lastAsked: null, reports: operators ? NO_REPORTS_YET : null, lending: null, log: () => {} },
    story: { files: { asks: null, story: null, pages: null }, asks: null, feed: { follow: () => {}, keepOpen: () => {} }, hello: () => ({}) },
    chat: { chats: null, refusedByGate: () => false },
  } as unknown as WebParts);
  const api = createApi({ features, log: () => {} });
  await api.ready();
  const port = await listening(t, (req, res) => api.answer(req, res));
  const ask = (method: string, path: string, body = "") => new Promise<[status: number | undefined, body: unknown]>((resolve, reject) => {
    http.request({ host: "127.0.0.1", port, method, path, headers: { "content-length": Buffer.byteLength(body) }, signal: AbortSignal.timeout(20_000) }, async (res) => {
      let text = "";
      for await (const c of res) text += c;
      resolve([res.statusCode, text.startsWith("{") ? JSON.parse(text) : text]);
    }).on("error", reject).end(body);
  });
  return { ask, passedOn, costs };
}

const NO_MODEL = {
  "no name": "",
  "a name that is too short": "1".repeat(31),
  "a name that is too long": "1".repeat(45),
  "a very long name": "1".repeat(200),
  "a letter base58 doesn't have": "0".repeat(40),
  "a first letter written as a percent code": `%34${MODEL.slice(1)}`,
  "a slash written as a percent code": `..%2f${MODEL}`,
  "a slash after it": `${MODEL}/`,
  "another part after it": `${MODEL}/x`,
  "two slashes before it": `/${MODEL}`,
};
for (const [what, name] of Object.entries(NO_MODEL)) {
  test(`an upload's address with ${what} is answered as operators' downloads are, free and without the node`, async (t) => {
    for (const lane of [true, false]) {
      const open = await served(t, { lane });
      const shut = await served(t, { lane, operators: false });
      const at = `/sync/upload/${name}?at=0`;
      assert.deepEqual([await open.ask("GET", at), await shut.ask("GET", at)], [[404, NOTHING_HERE], [404, NOT_OPEN]]);
      for (const method of ["POST", "HEAD", "PUT", "DELETE"]) assert.deepEqual([method, ...(await open.ask(method, at, method === "POST" ? "piece" : ""))], [method, 404, NO_BODY]);
      assert.deepEqual([open.passedOn, open.costs], [[], []]);
    }
  });
}

test("the word upload written with a percent code isn't an upload, and is answered as operators' downloads are", async (t) => {
  const { ask, passedOn } = await served(t);
  const at = `/sync/%75pload/${MODEL}`;
  assert.deepEqual([await ask("GET", at), await ask("POST", at, "piece"), passedOn], [[404, NOTHING_HERE], [404, NO_BODY], []]);
});

test("a model's own address is an upload's, whether or not operators are let in", async (t) => {
  for (const operators of [true, false]) {
    const { ask, passedOn, costs } = await served(t, { operators });
    await ask("GET", `/sync/upload/${MODEL}`);
    await ask("POST", `/sync/upload/${MODEL}?at=0`, "piece");
    assert.deepEqual([passedOn, costs], [[`GET /sync/upload/${MODEL}`, `POST /sync/upload/${MODEL}?at=0`], [5, 5]]);
  }
});

test("without the lane a model's own address says so, by either method", async (t) => {
  const { ask, costs } = await served(t, { lane: false });
  for (const method of ["GET", "POST"]) assert.deepEqual(await ask(method, `/sync/upload/${MODEL}`), [404, NO_LANE]);
  assert.deepEqual(costs, []);
});
