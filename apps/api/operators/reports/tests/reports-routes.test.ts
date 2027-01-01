import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { CALLER, reportsFrom, served } from "../../tests/fixtures/served.ts";
import { at, keeping, machine } from "./a-chain.ts";

const TODAY = "2026-12-28";

async function answering(t: TestContext, answer: http.RequestListener): Promise<string> {
  const server = http.createServer(answer);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function collecting(t: TestContext, given: Parameters<typeof keeping>[1] = {}) {
  const { reports, ...kept } = await keeping(t, given);
  const { ask, ...rest } = await served(t, { reports });
  const post = async (body: unknown) => {
    const r = await ask("POST", "/feed/operators", { body: typeof body === "string" ? body : JSON.stringify(body) });
    return [r.status, r.body];
  };
  return { ...kept, ...rest, ask, post, reports };
}

test("a report whose block is ours is taken, and answered as operators' programs read it", async (t) => {
  const { post, today, costs } = await collecting(t);

  const [status, body] = await post(machine().daily(TODAY));

  const { id } = JSON.parse(fs.readFileSync(today, "utf8"));
  assert.deepEqual([status, body], [200, { ok: true, id, agrees: true, operators: 0, active: 0, reports: 0 }]);
  assert.deepEqual(costs, [[CALLER, 5]]);
});

test("a report about a block we no longer hold is taken without a verdict", async (t) => {
  const nodeUrl = await answering(t, async (req, res) => {
    const { method } = JSON.parse(Buffer.concat(await req.toArray()).toString("utf8"));
    res.end(JSON.stringify(method === "getSlot" ? { result: 3942 } : { error: { code: -32009, message: "Slot was skipped, or missing" } }));
  });
  const { post } = await collecting(t, { nodeUrl });

  const [status, body] = await post(machine().differing(TODAY, 3900));

  assert.deepEqual([status, body.agrees], [200, null]);
});

const REFUSED: [what: string, made: () => object, status: number, body: object][] = [
  ["is no report", () => ({ message: "hello", signature: "x" }), 400, { error: "report", message: "That isn't an operator's report." }],
  ["has no message", () => ({}), 400, { error: "report", message: "That isn't an operator's report." }],
  ["is for another chain", () => machine().daily(TODAY, { genesis: machine().key }), 400, { error: "chain", message: "That report is for another chain than this one." }],
  ["is for another day", () => machine().daily("2026-12-27"), 400, { error: "stale", message: "That report is for another day than this clock's. Check the operator's clock." }],
  ["another key signed", () => ({ ...machine().daily(TODAY), signature: machine().daily(TODAY).signature }), 400, { error: "signature", message: "The signature isn't the report's key's." }],
  ["is past our newest block", () => machine().daily(TODAY, { slot: 5000 }), 400, { error: "ahead", message: "That report's block is past this chain's newest block." }],
  ["shows a time of day", () => machine().daily(TODAY, { slot: 3900 }), 400, { error: "day", message: "A report must be about the last block of a day, so it doesn't show when the machine was on." }],
];
for (const [what, made, status, body] of REFUSED) {
  test(`a report that ${what} is refused in the operator's words`, async (t) => {
    const { post } = await collecting(t);

    assert.deepEqual(await post(made()), [status, body]);
  });
}

test("one address may bring five new keys a day", async (t) => {
  const { post } = await collecting(t);
  for (let i = 0; i < 5; i++) assert.equal((await post(machine().daily(TODAY)))[0], 200);

  assert.deepEqual(await post(machine().daily(TODAY)), [429, { error: "rate", message: "That's a lot of new operators from one place today." }]);
});

const FULL = { error: "log", message: "This server's log of reports is full. Reports aren't taken for now." };
const DOWN = { error: "down", message: "The chain isn't answering right now. The next report will do." };
for (const [what, given, body] of [
  ["the log is full", { maxBytes: 0 }, FULL],
  ["the node is down", { nodeUrl: "http://127.0.0.1:1" }, DOWN],
] satisfies [what: string, given: Parameters<typeof keeping>[1], body: object][]) {
  test(`when ${what}, a report is refused 503 and the next one will do`, async (t) => {
    const { post } = await collecting(t, given);

    assert.deepEqual(await post(machine().daily(TODAY)), [503, body]);
  });
}

for (const [what, answer] of [
  ["answers no JSON", (_req, res) => res.end("<html>")],
  ["cuts its answer off", (_req, res) => res.writeHead(200, { "Content-Length": 100 }).write("{", () => res.destroy())],
] satisfies [what: string, answer: http.RequestListener][]) {
  test(`when the node ${what}, a report is refused 503 and the next one will do`, async (t) => {
    const { post } = await collecting(t, { nodeUrl: await answering(t, answer) });

    assert.deepEqual(await post(machine().daily(TODAY)), [503, DOWN]);
  });
}

test("a report that can't be written down is refused 503 and the next one will do", async (t) => {
  const { post, today } = await collecting(t);
  fs.mkdirSync(today);

  assert.deepEqual(await post(machine().daily(TODAY)), [503, { error: "down", message: "The report couldn't be saved just now. The next one will do." }]);
});

const NOT_A_REPORT = "That isn't an operator's report.";
test("a post of 8,192 bytes is read and one byte more isn't, and only a JSON object is a report", async (t) => {
  const { post } = await collecting(t);
  const sized = (bytes: number) => JSON.stringify({ message: "x".repeat(bytes - '{"message":""}'.length) });

  assert.deepEqual(await post(sized(8192)), [400, { error: "report", message: NOT_A_REPORT }]);
  assert.deepEqual(await post(sized(8193)), [413, { error: "size", message: NOT_A_REPORT }]);
  for (const body of ["", "nope", "[]", "null", "7", '"a"', "{"]) assert.deepEqual(await post(body), [400, { error: "body", message: NOT_A_REPORT }], body);
});

test("a report is read whatever type and spelling its sender gives it", async (t) => {
  const { ask } = await collecting(t);

  for (const type of ["application/json", "text/plain", "not a type"]) {
    const { status, body } = await ask("POST", "/feed/operators", { body: '{"a":"\ufeff"}', headers: { "Content-Type": type } });
    assert.deepEqual([status, body.error], [400, "report"], type);
  }
});

test("a refused post leaves the operator's connection open for the next one", async (t) => {
  const { ask } = await collecting(t);

  for (const body of ["x".repeat(8193), "nope", "{}"]) {
    const { status, headers } = await ask("POST", "/feed/operators", { body, headers: { Connection: "keep-alive" } });
    assert.deepEqual([headers.connection], ["keep-alive"], String(status));
  }
});

test("the log of reports is read from any byte, in whole lines, once the day is over", async (t) => {
  const { ask, post, until, byDay, costs } = await collecting(t);
  for (const who of [machine(), machine()]) await post(who.daily(TODAY));
  await until("2026-12-29T00:00");
  costs.length = 0;

  const whole = await ask("GET", "/feed/operators");
  const lines = fs.readFileSync(byDay, "utf8");
  const rest = await ask("GET", `/feed/operators?from=${lines.indexOf("\n") + 1}`);

  assert.deepEqual([whole.status, whole.text, lines.split("\n").length], [200, lines, 3]);
  assert.deepEqual(["content-type", "cache-control", "x-operators-next", "x-operators-size", "access-control-expose-headers"].map((name) => whole.headers[name]), ["application/x-ndjson; charset=utf-8", "no-store", String(Buffer.byteLength(lines)), String(Buffer.byteLength(lines)), "X-Operators-Next, X-Operators-Size"]);
  assert.equal(rest.text, lines.slice(lines.indexOf("\n") + 1));
  assert.deepEqual(costs, [[CALLER, 10], [CALLER, 10]]);
});

test("a log with no day over yet, and a read from past its end, are refused", async (t) => {
  const { ask, post, until } = await collecting(t);
  await post(machine().daily(TODAY));
  const { status, body } = await ask("GET", "/feed/operators");
  await until("2026-12-29T00:00");

  const past = await ask("GET", "/feed/operators?from=99999999");

  assert.deepEqual([status, body], [404, { error: "none", message: "No operator has reported here." }]);
  assert.deepEqual([past.status, past.body.error], [416, "range"]);
});

test("the list says of an operator what its last report and its earlier ones say", async (t) => {
  const { ask, post, until } = await collecting(t);
  const [who, joining] = [machine(), machine()];
  await post(who.daily(TODAY, { solana: 3887, answers: { mode: "picked", from: 1100, seen: 81200, run: 4060 } }));
  await until("2026-12-29T09:00");
  await post(joining.daily("2026-12-29"));

  const { status, headers, body } = await ask("GET", "/feed/operators/list");

  assert.deepEqual([status, headers["cache-control"], body.count, body.active, body.reports, body.writers], [200, "no-store", 1, 1, 1, null]);
  assert.deepEqual(body.list, [
    {
      key: who.key,
      first: "2026-12-07",
      last: "2026-12-28",
      active: true,
      reports: 1,
      slot: 3887,
      from: 1000,
      checked: 2887,
      agrees: true,
      disagrees: null,
      disagreed: 0,
      fault: null,
      verdict: null,
      odd: { at: [], after: 3 },
      solana: 3887,
      answers: { mode: "picked", from: 1100, seen: 81200, run: 4060, taken: 0, recorded: [] },
      software: "neuron-node 0.2.0",
      old: false,
      linked: null,
    },
  ]);
  assert.deepEqual(body.pending, [{ key: joining.key, job: "checks", since: "2026-12-07" }]);
});

test("the list stops at five hundred machines of each kind, and still counts them all", async (t) => {
  const many = Array.from({ length: 501 }, (_, n) => ({ key: `${n}` }));
  const { ask } = await served(t, { reports: reportsFrom({ list: () => many, pending: () => many, info: () => ({ operators: 501, active: 0, reports: 501 }) }) });

  const { body } = await ask("GET", "/feed/operators/list");

  assert.deepEqual([body.count, body.list.length, body.pending.length], [501, 500, 500]);
});

test("a server that collects no reports refuses each reports address for free", async (t) => {
  const { ask, costs } = await served(t);

  const list = await ask("GET", "/feed/operators/list");
  const post = await ask("POST", "/feed/operators", { body: "{}" });

  for (const { status, body } of [list, post]) assert.deepEqual([status, body], [404, { error: "closed", message: "Nobody collects operators' reports here." }]);
  assert.deepEqual(costs, []);
});

test("an operator past the allowance is refused in the words of each address", async (t) => {
  const { ask } = await served(t, { allowed: () => false, reports: reportsFrom({ file: () => import.meta.filename, take: async () => ({}), list: () => [], pending: () => [], info: () => ({}) }) });

  const answers = [await ask("GET", "/feed/operators"), await ask("GET", "/feed/operators/list"), await ask("POST", "/feed/operators", { body: "{}" })];

  const [busy, many] = ["Too many requests; try again in a few seconds", "That's a lot at once from one place. Try again in a few seconds."];
  assert.deepEqual(answers.map(({ status, body }) => [status, body]), [[429, { error: "rate", message: busy }], [429, { error: "rate", message: busy }], [429, { error: "rate", message: many }]]);
});

test("near misses of the reports' addresses are nobody's", async (t) => {
  const { ask } = await collecting(t);

  for (const [method, at] of [["GET", "/feed/operators/"], ["GET", "/feed/operators/list/"], ["GET", "/feed/operatorsx"], ["POST", "/feed/operators/list"], ["PUT", "/feed/operators"], ["OPTIONS", "/feed/operators"], ["GET", "/feed/operators/lis%74"]] as const) {
    const { status, text } = await ask(method, at);
    assert.deepEqual([status, text], [404, ""], `${method} ${at}`);
  }
});
