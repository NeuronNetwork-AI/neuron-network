import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { createApi } from "../../contract/index.ts";
import { PrivateRoom } from "../private-room.ts";
import { privateQuestionRoutes } from "../routes.ts";
import { aLockedQuestion, askersKey, joinFor, LISTED, NONCE, PIECE, SITE } from "./a-room.ts";

const KEY = askersKey("k");
const EXCHANGE = "A".repeat(1496);
const WRAPPED = "A".repeat(64);
const { openings, ...rest } = aLockedQuestion();
const LOCKED = { ...rest, openings: openings.map(({ machine }) => ({ machine, exchange: EXCHANGE, wrappedKey: WRAPPED })) };
const PATHS = ["ask", "read", "stop", "machine/join", "machine/turn"];

type Given = { room?: PrivateRoom | null; allowed?: (client: string, calls: number) => boolean };

async function served(t: TestContext, { room = new PrivateRoom({ listed: LISTED, site: SITE, mostBytes: 1e7, onWrong: () => {} }), allowed }: Given = {}) {
  const costs: number[] = [];
  const logged: string[] = [];
  const spend = allowed ?? ((_client: string, calls: number) => costs.push(calls) > 0);
  const api = createApi({ features: [privateQuestionRoutes({ allowed: spend, room })], log: (line) => logged.push(line) });
  await api.ready();
  const server = http.createServer((req, res) => api.answer(req, res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const post = async (path: string, body: unknown) => {
    const answer = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/feed/private/${path}`, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
    return { status: answer.status, body: (await answer.json()) as Record<string, any> };
  };
  return { post, costs, logged };
}

const joinBody = (machine: string) => ({ ...joinFor(machine), signature: Buffer.from(joinFor(machine).signature).toString("base64") });

test("every address is closed where no machines are listed", async (t) => {
  const { post, costs } = await served(t, { room: null });
  const answers = await Promise.all(PATHS.map((path) => post(path, "{}")));

  assert.deepEqual(answers, PATHS.map(() => ({ status: 404, body: { error: "closed", message: "Private questions aren't open here." } })));
  assert.deepEqual(costs, []);
});

test("a question goes to a machine as it was locked, and its asker reads what the machine sends", async (t) => {
  const { post, costs, logged } = await served(t);
  const passes = await Promise.all(LISTED.slice(0, 2).map(async (machine) => (await post("machine/join", joinBody(machine))).body["pass"]));
  const asked = await post("ask", { key: KEY, locked: LOCKED });
  const [turn] = await Promise.all(passes.map((pass: string) => post("machine/turn", { pass, turn: 1, tells: [] })));
  const question: string = turn?.body["orders"][0].question;
  await post("machine/turn", { pass: passes[0], turn: 2, tells: [{ tell: "started", question, nonce: NONCE }, { tell: "piece", question, piece: PIECE }] });
  const read = await post("read", { key: KEY, from: 1 });

  assert.deepEqual(asked, { status: 200, body: { kept: true } });
  assert.deepEqual(turn?.body["orders"].map((order: { locked: string }) => ({ ...order, locked: JSON.parse(order.locked) })), [{ do: "answer", question, locked: LOCKED }]);
  assert.notEqual(question, LOCKED.fingerprint);
  assert.deepEqual(read, { status: 200, body: { told: [{ tell: "piece", machine: LISTED[0], piece: PIECE }], next: 2, ended: false, ahead: null } });
  assert.deepEqual(await post("stop", { key: KEY }), { status: 200, body: { stopped: true } });
  assert.deepEqual([costs, logged], [[5, 5, 30], []]);
});

test("a wrong key or pass is refused and costs calls, so nobody can guess one", async (t) => {
  const { post, costs } = await served(t);
  const answers = [await post("read", { key: KEY, from: 0 }), await post("stop", { key: KEY }), await post("machine/turn", { pass: KEY, turn: 1, tells: [] })];

  assert.deepEqual(answers.map(({ status, body }) => [status, body["error"]]), [[404, "box"], [404, "box"], [401, "pass"]]);
  assert.deepEqual(costs, [5, 5, 5]);
});

test("whoever is over the limit is refused before the question is read", async (t) => {
  const { post } = await served(t, { allowed: () => false });

  assert.deepEqual([(await post("ask", "not json")).status, (await post("machine/join", "not json")).status], [429, 429]);
});

test("a body of the wrong shape or size is refused in plain words", async (t) => {
  const { post, logged } = await served(t);
  const wrong = [
    ["ask", "not json"],
    ["ask", { key: KEY, locked: { ...LOCKED, words: "What is this rash?" } }],
    ["ask", { key: "short", locked: LOCKED }],
    ["ask", { key: KEY, locked: { ...LOCKED, openings: Array(21).fill(LOCKED.openings[0]) } }],
    ["read", { key: KEY, from: -1 }],
    ["machine/turn", { pass: KEY, turn: 1, tells: [{ tell: "piece", question: LOCKED.fingerprint, piece: "AAAA" }] }],
  ] as const;
  const statuses = [];
  for (const [path, body] of wrong) statuses.push((await post(path, body)).status);
  const tooLong = await post("machine/turn", { pass: KEY, turn: 1, tells: [], more: "A".repeat(65_536) });

  assert.deepEqual(statuses, wrong.map(() => 400));
  assert.deepEqual([tooLong.status, tooLong.body["error"]], [413, "size"]);
  assert.deepEqual(logged, []);
});

test("a machine that isn't let in is told why", async (t) => {
  const { post } = await served(t);
  const [machine = ""] = LISTED;
  const stranger = await post("machine/join", { ...joinBody(machine), machine: "ab".repeat(32) });
  const skipped = await post("machine/join", joinBody(machine));
  const turn = await post("machine/turn", { pass: skipped.body["pass"], turn: 5, tells: [] });

  assert.deepEqual([stranger.status, stranger.body["error"]], [403, "not-listed"]);
  assert.deepEqual([turn.status, turn.body["error"]], [409, "turn"]);
});
