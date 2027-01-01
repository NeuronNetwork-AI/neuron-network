import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { createApi } from "../../contract/index.ts";
import { operatorsRoutes } from "../index.ts";
import type { OperatorsParts } from "../index.ts";
import { reportsFrom } from "./fixtures/served.ts";

const address = () => Keypair.generate().publicKey.toBase58();
const listen = (server: http.Server) => new Promise<string>((resolve) => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));

type Given = Partial<OperatorsParts> & { nodeStatus?: number; holdDownloads?: boolean };

async function served(t: TestContext, deps: Given = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-routes-"));
  const asked: (string | undefined)[] = [];
  const costs: number[] = [];
  const waiting: (() => void)[] = [];
  const { nodeStatus = 200, holdDownloads = false, ...given } = deps;
  const node = http.createServer((req, res) => {
    asked.push(req.url);
    req.resume();
    const answer = () => res.writeHead(nodeStatus, { "Content-Type": "application/json" }).end("{}");
    req.on("end", () => (holdDownloads ? waiting.push(answer) : answer()));
  });
  const nodeUrl = await listen(node);
  const servers = [node];
  t.after(() => {
    for (const s of servers) {
      s.close();
      s.closeAllConnections();
    }
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  const operators = operatorsRoutes({ allowed: (client, calls) => costs.push(calls) > 0, nodeUrl: () => nodeUrl, lane: true, lists: { dataDir, first: [], chances: 3 }, startedAt: 0, lastAsked: null, reports: null, lending: null, ...given });
  const api = createApi({ features: [operators], log: () => {} });
  await api.ready();
  const server = http.createServer((req, res) => api.answer(req, res));
  servers.push(server);
  const url = await listen(server);
  const call = async (method: string, at: string, body: string | null = null, headers: Record<string, string> = {}) => {
    const r = await fetch(url + at, { method, body, headers });
    const text = await r.text();
    return { status: r.status, body: text.startsWith("{") ? JSON.parse(text) : text };
  };
  return { call, asked, costs, waiting };
}

const openReports = (file: string | null) => reportsFrom({ file: () => file, take: async (body: unknown) => ({ ok: true, got: body }), list: () => [{ key: "b" }], pending: () => [{ key: "a" }], info: () => ({ operators: 1, active: 0, reports: 4 }) });
const lendingFrom = (part: object) => part as NonNullable<OperatorsParts["lending"]>;

const WALLET = address();
const ROUTES = [
  { method: "GET", at: "/feed/operators/list", cost: 2, closed: "closed" },
  { method: "POST", at: "/feed/operators", cost: 5, closed: "closed" },
  { method: "GET", at: `/feed/operators/status?key=${WALLET}`, cost: 2, closed: "lane" },
  { method: "GET", at: "/feed/operators/cards", cost: 2, closed: "lend" },
  { method: "POST", at: "/feed/operators/link", cost: 2, closed: "lend" },
  { method: "POST", at: "/feed/operators/mine", cost: 2, closed: "lend" },
  { method: "POST", at: "/feed/operators/sign-in", cost: 5, closed: "lend" },
  { method: "POST", at: "/feed/operators/sign-out", cost: 5, closed: "lend" },
  { method: "GET", at: "/sync", cost: 1, closed: "closed" },
  { method: "GET", at: "/sync/genesis.json", cost: 1, closed: "closed" },
  { method: "GET", at: "/sync/blocks", cost: 1, closed: "closed" },
  { method: "GET", at: "/sync/snapshot/12", cost: 20, closed: "closed" },
  { method: "GET", at: "/sync/file/models/a.nllm", cost: 20, closed: "closed" },
  ...["take", "words", "answers", "checked", "invite", "join", "requests", "link", "unblock"].map((call) => ({ method: "POST", at: `/sync/work/${call}`, cost: 1, closed: "lane" })),
];

for (const { method, at, cost, closed } of ROUTES) {
  const body = method === "POST" ? "{}" : undefined;
  test(`${method} ${at.split("?")[0]} answers when open, costs ${cost}, and says when it is closed`, async (t) => {
    const lending = lendingFrom({ prepareLink: () => ({ sign: "text" }), mine: () => [], signIns: { prepare: () => ({ sign: "text" }), walletOf: () => WALLET, signOut: () => {} } });
    const open = await served(t, { reports: openReports(null), lending });
    assert.equal((await open.call(method, at, body)).status, 200);
    assert.deepEqual(open.costs, [cost]);
    const shut = await served(t, { lane: false, lists: null });
    const answer = await shut.call(method, at, body);
    assert.deepEqual([answer.status, answer.body.error], [404, closed]);
  });
}

test("a machine the node answered is remembered as asking for work, and a refused one isn't", async (t) => {
  const noted: string[] = [];
  const lastAsked = { note: (key: string) => noted.push(key), last: () => null };
  const headers = { "x-neuron-key": WALLET };
  const taken = await served(t, { lastAsked });
  await taken.call("POST", "/sync/work/take", "{}", headers);
  await taken.call("POST", "/sync/work/words", "{}", headers);
  assert.deepEqual(noted, [WALLET]);
  const refused = await served(t, { lastAsked, nodeStatus: 403 });
  await refused.call("POST", "/sync/work/take", "{}", headers);
  assert.deepEqual(noted, [WALLET]);
});

test("a request to join that the node refused doesn't use up the five", async (t) => {
  const { call } = await served(t, { nodeStatus: 403 });
  for (let i = 0; i < 7; i++) assert.equal((await call("POST", "/sync/work/join", "{}")).status, 403);
});

test("four big downloads run at once, a fifth waits its turn, and small ones still pass", async (t) => {
  const { call, waiting } = await served(t, { reports: openReports(null), holdDownloads: true });
  const until = async (count: number) => {
    while (waiting.length < count) await new Promise((resolve) => setImmediate(resolve));
  };
  const big = Array.from({ length: 4 }, () => call("GET", "/sync/snapshot/12"));
  await until(4);
  const fifth = await call("GET", "/sync/snapshot/12");
  assert.deepEqual([fifth.status, fifth.body.error], [429, "busy"]);
  const small = call("GET", "/sync/genesis.json");
  await until(5);
  waiting.splice(0).forEach((answer) => answer());
  assert.deepEqual((await Promise.all([...big, small])).map((r) => r.status), [200, 200, 200, 200, 200]);
  const next = call("GET", "/sync/snapshot/12");
  await until(1);
  waiting.splice(0).forEach((answer) => answer());
  assert.equal((await next).status, 200);
});

test("the log of reports is sent from its file", async (t) => {
  const { call, costs } = await served(t, { reports: openReports(import.meta.filename) });
  assert.equal((await call("GET", "/feed/operators")).status, 200);
  assert.deepEqual(costs, [10]);
});

test("a server that collects no reports says so on every reports route", async (t) => {
  const { call, asked } = await served(t);
  assert.equal((await call("GET", "/feed/operators")).status, 404);
  assert.equal((await call("POST", "/feed/operators", "{}")).body.error, "closed");
  assert.equal((await call("GET", "/feed/operators/list")).body.error, "closed");
  assert.equal((await call("GET", "/sync/genesis.json")).body.error, "closed");
  assert.deepEqual(asked, []);
});

test("a report is taken, and one too long or not JSON is turned down", async (t) => {
  const { call } = await served(t, { reports: openReports(null) });
  assert.deepEqual(await call("POST", "/feed/operators", '{"a":1}'), { status: 200, body: { ok: true, got: { a: 1 } } });
  assert.equal((await call("POST", "/feed/operators", "x".repeat(8193))).status, 413);
  assert.equal((await call("POST", "/feed/operators", "nope")).status, 400);
});

test("the list holds the checkers, the writers and the machines joining", async (t) => {
  const { call } = await served(t, { reports: openReports(null) });
  const { status, body } = await call("GET", "/feed/operators/list");
  assert.equal(status, 200);
  const { at, ...rest } = body;
  assert.ok(Math.abs(Date.now() - Date.parse(at)) < 60_000);
  assert.deepEqual(rest, { count: 1, active: 0, reports: 4, list: [{ key: "b", old: false, linked: false }], writers: [], pending: [{ key: "a" }] });
});

test("a machine asks where it stands, and only a real address is answered", async (t) => {
  const { call } = await served(t);
  assert.equal((await call("GET", "/feed/operators/status?key=zz")).body.error, "key");
  assert.equal((await call("GET", `/feed/operators/status?key=${address()}`)).status, 200);
});

test("a chain without the lane takes no machine's work and no request to join", async (t) => {
  const { call, asked } = await served(t, { lane: false, lists: null });
  assert.equal((await call("POST", "/sync/work/take", "{}")).body.error, "lane");
  assert.equal((await call("GET", `/feed/operators/status?key=${address()}`)).body.error, "lane");
  assert.deepEqual(asked, []);
});

test("one address may ask to join five times an hour", async (t) => {
  const { call } = await served(t);
  const statuses: number[] = [];
  for (let i = 0; i < 6; i++) statuses.push((await call("POST", "/sync/work/join", "{}")).status);
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429]);
});

test("a download passes only the numbers a request for blocks takes, and nothing outside /sync", async (t) => {
  const { call, asked } = await served(t, { reports: openReports(null) });
  await call("GET", "/sync/blocks?after=3&limit=x&evil=1");
  assert.equal((await call("GET", "/sync/secret")).status, 404);
  assert.deepEqual(await call("GET", "/syncs"), { status: 404, body: "" });
  assert.deepEqual(asked, ["/sync/blocks?after=3"]);
});

test("a caller past the allowance is turned down before the node is asked", async (t) => {
  const { call, asked } = await served(t, { allowed: () => false, reports: openReports(null) });
  for (const [method, at] of [["GET", "/sync"], ["POST", "/sync/work/take"], ["POST", "/feed/operators"], ["GET", "/feed/operators/list"]] as const) {
    assert.equal((await call(method, at, method === "POST" ? "{}" : undefined)).status, 429, at);
  }
  assert.deepEqual(asked, []);
});

test("an error nobody expected answers with an empty 500, is logged, and keeps the server up", async (t) => {
  const logged: string[] = [];
  const reports = { ...openReports(null), take: async () => { throw new Error("boom"); } };
  const { call } = await served(t, { reports, log: (line) => logged.push(line) });
  assert.deepEqual(await call("POST", "/feed/operators", "{}"), { status: 500, body: "" });
  assert.match(logged.join(), /^operators: a report failed: Error: boom/);
  assert.equal((await call("GET", "/feed/operators/list")).status, 200);
});
