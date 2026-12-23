import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import type { AddressInfo } from "node:net";
import test from "node:test";
import type { TestContext } from "node:test";
import { z } from "zod";
import { createApi, documentOf, isTooLong, isUnreadable, refusal, typed } from "./index.ts";
import type { Feature } from "./index.ts";

const FAILED = { error: "server", message: "Something went wrong here. Try again in a moment." };

const echo: Feature = async (app) => {
  typed(app).post("/feed/echo", {
    schema: { body: z.record(z.string(), z.unknown()), response: { 200: z.object({ got: z.unknown() }), 400: refusal(["body"]), 413: refusal(["size"]) } },
    errorHandler: (error, _request, reply) => {
      if (isTooLong(error)) return reply.code(413).send({ error: "size", message: "Too long" });
      if (isUnreadable(error)) return reply.code(400).send({ error: "body", message: "Not an object" });
      throw error;
    },
  }, async (request) => {
    if (request.body["break"]) throw new Error("the node went away");
    if (request.body["misread"]) return { got: JSON.parse("half an answ") };
    return { got: request.body };
  });
  typed(app).get("/feed/card/:id", { schema: { params: z.object({ id: z.string() }), response: { 200: z.object({ id: z.string() }) } } }, async (request) => ({ id: request.params.id }));
};

async function served(t: TestContext) {
  const said: string[] = [];
  const api = createApi({ features: [echo], log: (line) => said.push(line) });
  await api.ready();
  const server = http.createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "https://a.page");
    api.answer(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (body: string, headers: Record<string, string> = {}) => fetch(`${base}/feed/echo`, { method: "POST", body, headers });
  return { base, post, said };
}

test("answers are plain JSON that nothing caches, and keep the headers the server set before", async (t) => {
  const { post } = await served(t);

  const answer = await post('{"a":1}');

  assert.deepEqual([answer.status, await answer.json()], [200, { got: { a: 1 } }]);
  assert.deepEqual(["content-type", "cache-control", "access-control-allow-origin"].map((name) => answer.headers.get(name)), ["application/json", "no-store", "https://a.page"]);
});

test("bodies are read as JSON whatever type the page says it sends", async (t) => {
  const { post } = await served(t);

  for (const type of ["text/plain", "application/x-www-form-urlencoded", "not a type"]) {
    assert.equal((await post("{}", { "content-type": type })).status, 200, type);
  }
});

test("oversized means more than 4,096 bytes", async (t) => {
  const { post } = await served(t);
  const sized = (bytes: number) => JSON.stringify({ a: "x".repeat(bytes - '{"a":""}'.length) });

  assert.equal((await post(sized(4096))).status, 200);
  assert.equal((await post(sized(4097))).status, 413);
});

test("unreadable is anything but one JSON object", async (t) => {
  const { post } = await served(t);

  for (const body of ["", "nope", "[]", "null", "7"]) assert.equal((await post(body)).status, 400, body);
});

test("unknown addresses, methods and broken addresses get an empty 404", async (t) => {
  const { base } = await served(t);
  const asks = [["GET", "/feed/echo"], ["PUT", "/feed/echo"], ["POST", "/feed/echo/"], ["POST", "/feed/nope"], ["GET", "/feed/%zz"], ["POST", "/feed/ech%6F"]] as const;

  for (const [method, at] of asks) {
    const answer = await fetch(`${base}${at}`, method === "GET" ? { method } : { method, body: "y".repeat(9000) });
    assert.deepEqual([answer.status, answer.headers.get("content-type"), await answer.text()], [404, null, ""], `${method} ${at}`);
  }
});

test("failures nobody expected are logged without the query, and the server goes on answering", async (t) => {
  const { base, post, said } = await served(t);

  const failed = await fetch(`${base}/feed/echo?wallet=hidden`, { method: "POST", body: '{"break":true}' });

  assert.deepEqual([failed.status, await failed.json()], [500, FAILED]);
  assert.match(said[0] ?? "", /^POST \/feed\/echo failed: Error: the node went away/);
  assert.ok(!said[0]?.includes("hidden"));
  assert.equal((await post("{}")).status, 200);
});

test("mistakes inside a feature are never blamed on the caller, even when they look like a bad body", async (t) => {
  const { post, said } = await served(t);

  const failed = await post('{"misread":true}');

  assert.deepEqual([failed.status, await failed.json()], [500, FAILED]);
  assert.equal(said.length, 1);
});

test("callers that hang up part way through a body aren't logged as our failure", async (t) => {
  const { base, post, said } = await served(t);
  const { port } = new URL(base);

  const caller = net.connect(Number(port), "127.0.0.1");
  await new Promise<void>((sent) => caller.write('POST /feed/echo HTTP/1.1\r\nHost: x\r\nContent-Length: 50\r\n\r\n{"a":', () => sent()));
  await post("{}");
  await new Promise<void>((closed) => caller.on("close", () => closed()).destroy());

  assert.equal((await post("{}")).status, 200);
  assert.deepEqual(said, []);
});

test("parts of an address may be spelled with codes only where the route has a parameter", async (t) => {
  const { base } = await served(t);

  assert.deepEqual(await (await fetch(`${base}/feed/card/a%62c`)).json(), { id: "abc" });
  assert.equal((await fetch(`${base}/feed/c%61rd/abc`)).status, 404);
});

test("broken features stop the server from starting", async () => {
  const broken: Feature = async () => {
    throw new Error("a feature that can't load");
  };

  await assert.rejects(createApi({ features: [broken], log: () => {} }).ready(), /can't load/);
});

test("document lists each route with its answers", async () => {
  const { openapi, paths } = (await documentOf([echo])) as { openapi: string; paths: Record<string, { post: { responses: object } }> };

  assert.equal(openapi, "3.1.0");
  assert.deepEqual(Object.keys(paths), ["/feed/echo", "/feed/card/{id}"]);
  assert.deepEqual(Object.keys(paths["/feed/echo"]?.post.responses ?? {}), ["200", "400", "413"]);
});
