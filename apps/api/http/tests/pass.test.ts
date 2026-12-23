import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { pass } from "../pass.ts";
import { failsUntilFixed } from "../../../../tests/shared/fails-until-fixed.ts";

type Held = { closed: Promise<void> };

async function listen(t: TestContext, handler: http.RequestListener): Promise<string> {
  const server = http.createServer(handler);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function driverBefore(t: TestContext, node: string | http.RequestListener, answered?: (status: number) => void): Promise<string> {
  const nodeUrl = typeof node === "string" ? node : await listen(t, node);
  return listen(t, (req, res) => pass(req, res, new URL("/sync/work/take", nodeUrl), { "x-neuron-key": "k" }, answered));
}

test("a node that is down is answered 502 down", async (t) => {
  const url = await driverBefore(t, "http://127.0.0.1:1");

  const r = await fetch(url, { method: "POST", body: "{}" });

  assert.equal(r.status, 502);
  assert.equal(((await r.json()) as { error: string }).error, "down");
});

test("the node's status, type and body come back as the node sent them, never cached", async (t) => {
  const url = await driverBefore(t, (req, res) => res.writeHead(409, { "Content-Type": "text/x-node", "Cache-Control": "max-age=99" }).end("no such chain"));

  const r = await fetch(url);

  assert.deepEqual([r.status, r.headers.get("content-type"), r.headers.get("cache-control"), await r.text()], [409, "text/x-node", "no-store", "no such chain"]);
});

test("a posted body reaches the node with the headers the caller chose", async (t) => {
  let got: unknown;
  const url = await driverBefore(t, async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c);
    got = [req.method, req.headers["x-neuron-key"], req.headers["x-other"], Buffer.concat(chunks).toString()];
    res.end();
  });

  await fetch(url, { method: "POST", body: "words", headers: { "x-other": "not passed on" } });

  assert.deepEqual(got, ["POST", "k", undefined, "words"]);
});

test("an answer the node holds back is waited for", async (t) => {
  let release = (_answer: () => void): void => {};
  const asked = new Promise<() => void>((arrived) => {
    release = arrived;
  });
  const url = await driverBefore(t, (req, res) => release(() => res.end("work at last")));

  const answer = fetch(url).then((r) => r.text());
  (await asked)();

  assert.equal(await answer, "work at last");
});

test("a caller that leaves ends the request to the node", { timeout: 5000 }, async (t) => {
  let arrived = (_held: Held): void => {};
  const asked = new Promise<Held>((r) => (arrived = r));
  const url = await driverBefore(t, (req, res) => arrived({ closed: new Promise<void>((r) => res.on("close", r)) }));
  const leave = new AbortController();

  const answer = fetch(url, { signal: leave.signal });
  const held = await asked;
  leave.abort();

  await assert.rejects(answer, { name: "AbortError" });
  await held.closed;
});

test("an answer the node cuts off ends the caller's request too", { timeout: 5000 }, failsUntilFixed("pass.cjs leaves the caller waiting when the node drops the connection part way through its answer", async (t: TestContext) => {
  const url = await driverBefore(t, (req, res) => {
    res.writeHead(200, { "Content-Length": "100" });
    res.write("half", () => res.destroy());
  });

  const r = await fetch(url, { signal: AbortSignal.timeout(2000) });

  await assert.rejects(r.text(), { name: "TypeError" });
}));

test("the node's status is told once it answers", async (t) => {
  const told: number[] = [];
  const url = await driverBefore(t, (req, res) => res.writeHead(403).end(), (status) => told.push(status));

  await (await fetch(url)).text();

  assert.deepEqual(told, [403]);
});
