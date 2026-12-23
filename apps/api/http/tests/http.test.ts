import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo, Socket } from "node:net";
import os from "node:os";
import path from "node:path";
import { sendLog, postedObject, sendJson, clientOf } from "../index.ts";
import type { Allowed } from "../index.ts";

const CHUNK_BYTES = 256 * 1024;

async function served(t: TestContext, answer: http.RequestListener): Promise<string> {
  const server = http.createServer(answer);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function logServed(t: TestContext, text: string | null, allowed: Allowed = () => true) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-log-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "log.jsonl");
  if (text !== null) fs.writeFileSync(file, text);
  const url = await served(t, (req, res) => sendLog(req, res, { file, name: "Story", none: "No record yet.", allowed }));
  return (from?: number | string) => fetch(from === undefined ? url : `${url}/?from=${from}`);
}

test("a log is sent as whole lines, with where the next read starts", async (t) => {
  const ask = await logServed(t, '{"a":1}\n{"b":2}\n{"half":');
  const first = await ask();
  assert.equal(await first.text(), '{"a":1}\n{"b":2}\n');
  assert.equal(first.headers.get("x-story-next"), "16");
  assert.equal(first.headers.get("x-story-size"), "24");
  assert.equal(await (await ask(8)).text(), '{"b":2}\n');
});

test("a log longer than one chunk is cut after its last whole line", async (t) => {
  const line = `${"x".repeat(999)}\n`;
  const ask = await logServed(t, line.repeat(300));
  const text = await (await ask()).text();
  assert.equal(text.length, Math.floor(CHUNK_BYTES / line.length) * line.length);
});

test("a read starts at 0 up to the log's size, and nowhere else", async (t) => {
  const ask = await logServed(t, "12345\n");
  assert.equal((await ask(6)).status, 200);
  for (const from of [7, -1, 1.5, "x"]) assert.equal((await ask(from)).status, 416, String(from));
});

test("a log that isn't there says so, and a read costs ten calls", async (t) => {
  const missing = await logServed(t, null);
  assert.deepEqual(await (await missing()).json(), { error: "none", message: "No record yet." });
  const costs: number[] = [];
  const ask = await logServed(t, "1\n", (_client, calls) => costs.push(calls) === 0);
  assert.equal((await ask()).status, 429);
  assert.deepEqual(costs, [10]);
});

test("a posted object is read up to its limit, and nothing but an object is", async (t) => {
  const url = await served(t, async (req, res) => sendJson(res, 200, await postedObject(req, 10)));
  const post = async (body: string) => (await fetch(url, { method: "POST", body })).json();
  assert.deepEqual(await post('{"a":1234}'), { body: { a: 1234 } });
  assert.deepEqual(await post('{"a":12345}'), { status: 413 });
  for (const body of ["[1]", "null", "7", "{"]) assert.deepEqual(await post(body), { status: 400 }, body);
});

test("a caller is told apart by the address the site passes on, then by its own", () => {
  const socket = { remoteAddress: "3.3.3.3" } as Socket;
  assert.equal(clientOf({ headers: { "x-real-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" }, socket }), "1.1.1.1");
  assert.equal(clientOf({ headers: { "x-forwarded-for": "2.2.2.2, 9.9.9.9" }, socket }), "2.2.2.2");
  assert.equal(clientOf({ headers: {}, socket }), "3.3.3.3");
});
