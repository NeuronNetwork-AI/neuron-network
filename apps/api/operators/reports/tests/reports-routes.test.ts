import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { AppendLog, eachEntry } from "../../../append-log/index.ts";
import { openReports } from "../../index.ts";
import { address, CALLER, dataDirWith, reportsFrom, served } from "../../tests/fixtures/served.ts";
import type { ShownOperator } from "../operators.ts";
import type { ReportsLog } from "../reports-log.ts";

const CHAIN = "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B";
const HEADING = "Neuron Network: an operator's report";
const TIP = 5000;
const BLOCK = { blockhash: address(), stateRoot: "ab".repeat(32) };
const WRITTEN_BEFORE = path.join(import.meta.dirname, "../../tests/fixtures/written-by-the-first-version.jsonl");

type Collecting = { answer?: http.RequestListener; file?: string; log?: ReportsLog; maxBytes?: number; nodeUrl?: string };

const logFrom = (part: object) => part as ReportsLog;
const signed = (operator: Keypair, message: string) => ({ message, signature: Buffer.from(ed25519.sign(Buffer.from(message), operator.secretKey.slice(0, 32))).toString("base64") });
const report = (operator: Keypair, said: object = {}) =>
  signed(operator, `${HEADING}\n${JSON.stringify({ v: 1, genesis: CHAIN, key: operator.publicKey.toBase58(), slot: 4990, ...BLOCK, since: 1797000000, from: 4000, checked: 990, software: "neuron-node 0.1.0", at: Math.floor(Date.now() / 1000), ...said })}`);

const chainAnswering = async (req: http.IncomingMessage, res: http.ServerResponse) => {
  const { method, params } = JSON.parse(Buffer.concat(await req.toArray()).toString() || "{}");
  return res.end(JSON.stringify({ result: method === "getSlot" ? TIP : { blockhash: BLOCK.blockhash, neuron: { stateRoot: params[0] === 4990 ? BLOCK.stateRoot : "cd".repeat(32) } } }));
};

async function chainNode(t: TestContext, answer: http.RequestListener): Promise<string> {
  const server = http.createServer(answer);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function collecting(t: TestContext, { answer = chainAnswering, file = path.join(dataDirWith(t), "operators.jsonl"), log = new AppendLog(file), maxBytes = 1e9, nodeUrl }: Collecting = {}) {
  const url = nodeUrl ?? (await chainNode(t, answer));
  const reports = openReports({ log, logged: (add) => fs.existsSync(file) && eachEntry(file, add), file, maxBytes, oddAfter: 3, chain: CHAIN, nodeUrl: () => url });
  const { ask, ...rest } = await served(t, { reports });
  const post = async (body: unknown) => {
    const r = await ask("POST", "/feed/operators", { body: typeof body === "string" ? body : JSON.stringify(body) });
    return [r.status, r.body];
  };
  return { ask, post, file, reports, ...rest };
}

test("a report whose block is ours is taken, logged as it was signed, and answered as operators' programs read it", async (t) => {
  const operator = Keypair.generate();
  const { post, file, costs } = await collecting(t);
  const sent = report(operator);

  const [status, body] = await post(sent);

  const entry = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepEqual([status, body], [200, { ok: true, id: entry.id, agrees: true, operators: 0, active: 0, reports: 0 }]);
  assert.deepEqual(Object.keys(entry), ["at", "type", "id", "key", "slot", "agrees", "message", "signature", "prev"]);
  assert.deepEqual([entry.type, entry.key, entry.slot, entry.agrees, entry.message, entry.signature, entry.prev], ["report", operator.publicKey.toBase58(), 4990, true, sent.message, sent.signature, null]);
  assert.match(entry.id, /^[A-Za-z0-9_-]{12}$/);
  assert.deepEqual(costs, [[CALLER, 5]]);
});

test("a report whose block isn't ours is still taken, and says so", async (t) => {
  const { post } = await collecting(t);

  const [status, body] = await post(report(Keypair.generate(), { slot: 4991, checked: 991 }));

  assert.deepEqual([status, body.ok, body.agrees], [200, true, false]);
});

test("a report of a block we no longer hold is taken without a verdict", async (t) => {
  const answer = async (req: http.IncomingMessage, res: http.ServerResponse) => {
    const { method } = JSON.parse(Buffer.concat(await req.toArray()).toString());
    res.end(JSON.stringify(method === "getSlot" ? { result: TIP } : { error: { code: -32009, message: "Slot was skipped, or missing" } }));
  };
  const { post } = await collecting(t, { answer });

  const [status, body] = await post(report(Keypair.generate()));

  assert.deepEqual([status, body.agrees], [200, null]);
});

const now = () => Math.floor(Date.now() / 1000);
const REFUSED: [what: string, made: () => object, status: number, body: object][] = [
  ["is no report", () => ({ message: "hello", signature: "x" }), 400, { error: "report", message: "That isn't an operator's report." }],
  ["has no message", () => ({}), 400, { error: "report", message: "That isn't an operator's report." }],
  ["is for another chain", () => report(Keypair.generate(), { genesis: address() }), 400, { error: "chain", message: "That report is for another chain than this one." }],
  ["is too old", () => report(Keypair.generate(), { at: now() - 11 * 60 }), 400, { error: "stale", message: "That report's time is too far from this clock's. Check the operator's clock." }],
  ["is from the future", () => report(Keypair.generate(), { at: now() + 3 * 60 }), 400, { error: "stale", message: "That report's time is too far from this clock's. Check the operator's clock." }],
  ["another key signed", () => ({ ...report(Keypair.generate()), signature: signed(Keypair.generate(), "x").signature }), 400, { error: "signature", message: "The signature isn't the report's key's." }],
  ["is past our newest block", () => report(Keypair.generate(), { slot: 5006, checked: 1006 }), 400, { error: "ahead", message: "That report's block is past this chain's newest block." }],
];
for (const [what, made, status, body] of REFUSED) {
  test(`a report that ${what} is refused in the operator's words and isn't logged`, async (t) => {
    const { post, file } = await collecting(t);

    assert.deepEqual(await post(made()), [status, body]);
    assert.equal(fs.existsSync(file), false);
  });
}

test("the same report twice, and a second one a moment later, are refused, and the second says when to come back", async (t) => {
  const operator = Keypair.generate();
  const { post } = await collecting(t);
  const first = report(operator);
  await post(first);

  const again = await post(first);
  const [status, body] = await post(report(operator, { since: 1797000001 }));

  assert.deepEqual(again, [400, { error: "again", message: "That report was already sent." }]);
  assert.deepEqual([status, body.error, body.message], [429, "soon", "That key reported a moment ago."]);
  assert.ok(Number.isInteger(body.retryIn) && body.retryIn > 230 && body.retryIn <= 240, `${body.retryIn} seconds`);
});

test("two reports of one key at once: the second is told to try in five seconds", { timeout: 10_000 }, async (t) => {
  let arrived = (_waiting: number): void => {};
  const asked = new Promise<number>((resolve) => (arrived = resolve));
  const held: http.ServerResponse[] = [];
  const { post } = await collecting(t, { answer: (_req, res) => arrived(held.push(res)) });
  const operator = Keypair.generate();
  const first = post(report(operator));
  await asked;

  const second = await post(report(operator, { since: 1797000001 }));
  held.forEach((res) => res.destroy());

  assert.deepEqual(second, [429, { error: "soon", message: "That key is reporting right now.", retryIn: 5 }]);
  assert.deepEqual(await first, [503, { error: "down", message: "The chain isn't answering right now. The next report will do." }]);
});

test("one address may bring five new keys a day", async (t) => {
  const { post } = await collecting(t);
  for (let i = 0; i < 5; i++) assert.equal((await post(report(Keypair.generate())))[0], 200);

  assert.deepEqual(await post(report(Keypair.generate())), [429, { error: "rate", message: "That's a lot of new operators from one place today." }]);
});

const FULL = { error: "log", message: "This server's log of reports is full. Reports aren't taken for now." };
const UNSAVED = { error: "down", message: "The report couldn't be saved just now. The next one will do." };
const DOWN = { error: "down", message: "The chain isn't answering right now. The next report will do." };
for (const [what, given, body] of [
  ["the log is full", { maxBytes: 0 }, FULL],
  ["the log can't be written", { log: logFrom({ bytes: 0, add: () => false, info: () => ({}) }) }, UNSAVED],
  ["the node is down", { nodeUrl: "http://127.0.0.1:1" }, DOWN],
  ["the node answers no JSON", { answer: (_req, res) => res.end("<html>") }, DOWN],
  ["the node cuts its answer off", { answer: (_req, res) => res.writeHead(200, { "Content-Length": 100 }).write("{", () => res.destroy()) }, DOWN],
] satisfies [what: string, given: Collecting, body: object][]) {
  test(`when ${what}, a report is refused 503 and the next one will do`, async (t) => {
    const { post } = await collecting(t, given);

    assert.deepEqual(await post(report(Keypair.generate())), [503, body]);
  });
}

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

test("the log of reports is read from any byte, in whole lines", async (t) => {
  const { ask, costs } = await collecting(t, { file: WRITTEN_BEFORE, log: logFrom({ bytes: 0, info: () => ({}) }) });
  const lines = fs.readFileSync(WRITTEN_BEFORE, "utf8");

  const whole = await ask("GET", "/feed/operators");
  const rest = await ask("GET", `/feed/operators?from=${lines.indexOf("\n") + 1}`);

  assert.deepEqual([whole.status, whole.text], [200, lines]);
  assert.deepEqual(["content-type", "cache-control", "x-operators-next", "x-operators-size", "access-control-expose-headers"].map((name) => whole.headers[name]), ["application/x-ndjson; charset=utf-8", "no-store", String(Buffer.byteLength(lines)), String(Buffer.byteLength(lines)), "X-Operators-Next, X-Operators-Size"]);
  assert.equal(rest.text, lines.slice(lines.indexOf("\n") + 1));
  assert.deepEqual(costs, [[CALLER, 10], [CALLER, 10]]);
});

test("a log nobody has written to, and a read from past its end, are refused", async (t) => {
  const none = await collecting(t);
  const some = await collecting(t, { file: WRITTEN_BEFORE, log: logFrom({ bytes: 0, info: () => ({}) }) });

  const { status, body } = await none.ask("GET", "/feed/operators");
  const past = await some.ask("GET", "/feed/operators?from=99999999");

  assert.deepEqual([status, body], [404, { error: "none", message: "No operator has reported here." }]);
  assert.deepEqual([past.status, past.body.error], [416, "range"]);
});

test("the list says of an operator what its last report and its earlier ones say", async (t) => {
  const { ask } = await collecting(t, { file: WRITTEN_BEFORE });

  const { status, headers, body } = await ask("GET", "/feed/operators/list");

  const [odd, second, third, fourth, fifth] = body.list;
  assert.deepEqual([status, headers["cache-control"], body.count, body.active, body.reports, body.writers, body.pending], [200, "no-store", 5, 0, 21, null, []]);
  assert.deepEqual(odd, {
    key: "AKnL4NNf3DGWZJS6cPknBuEGnVsV4A4m5tgebLHaRSZ9",
    first: "2026-12-11T12:08:00.000Z",
    last: "2026-12-11T13:40:00.000Z",
    active: false,
    reports: 5,
    slot: 4990,
    from: 4000,
    checked: 990,
    agrees: true,
    disagrees: 4500,
    disagreed: 1,
    fault: null,
    verdict: { slot: 4500, kind: "odd", agree: 4 },
    odd: { at: [4500], after: 3 },
    solana: 4100,
    answers: null,
    software: "neuron-node 0.1.0",
    reconnecting: false,
  });
  assert.deepEqual(second.answers, { checked: true, from: 4200 });
  assert.deepEqual(third.answers, { mode: "picked", from: 4300, seen: 9, run: 4, taken: 0, recorded: [] });
  assert.deepEqual(fourth.answers, { mode: "all", from: 4300, seen: 5, run: 5, taken: 2, recorded: ["Ho9XRWbMcEN2ooZHB4HBnTpLYr4PpsPzvYQyKXyEFpsn"] });
  assert.deepEqual(fifth.answers, { mode: "none", from: null, seen: 9, run: 0, taken: 0, recorded: [] });
  assert.deepEqual(body.list.map((row: ShownOperator) => row.verdict && row.verdict.kind), ["odd", null, null, null, null]);
});

test("a report sent before the server restarted is still refused a second time", async (t) => {
  const operator = Keypair.generate();
  const before = await collecting(t);
  const sent = report(operator);
  await before.post(sent);

  const after = await collecting(t, { file: before.file });

  assert.deepEqual((await after.post(sent))[1].error, "again");
});

test("a server that collects no reports refuses each reports address for free", async (t) => {
  const { ask, costs } = await served(t);

  const list = await ask("GET", "/feed/operators/list");
  const post = await ask("POST", "/feed/operators", { body: "{}" });

  for (const { status, body } of [list, post]) assert.deepEqual([status, body], [404, { error: "closed", message: "Nobody collects operators' reports here." }]);
  assert.deepEqual(costs, []);
});

test("an operator past the allowance is refused in the words of each address", async (t) => {
  const { ask } = await served(t, { allowed: () => false, reports: reportsFrom({ file: WRITTEN_BEFORE, take: async () => ({}), list: () => ({ list: [] }), pending: () => [] }) });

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
