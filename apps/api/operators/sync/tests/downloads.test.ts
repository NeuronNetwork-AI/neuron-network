import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import type { IncomingMessage, ServerResponse } from "node:http";
import { failsUntilFixed } from "../../../../../tests/shared/fails-until-fixed.ts";
import { address, CALLER, COLLECTING, served } from "../../tests/fixtures/served.ts";
import type { Given } from "../../tests/fixtures/served.ts";

const NONE = { error: "none", message: "There is nothing here to follow." };
const CLOSED = { error: "closed", message: "This chain isn't open to operators." };
const BUSY = { error: "busy", message: "Others are downloading right now; try again in a minute" };

const open = (t: TestContext, parts: Given = {}) => served(t, { reports: COLLECTING, ...parts });

test("what a node says of an answer comes back, and nothing else it says does", async (t) => {
  const { ask } = await open(t, {
    answer: (_req, res) => res.writeHead(200, { "Content-Type": "application/x-ndjson", "Content-Encoding": "gzip", "Content-Length": "4", "X-Neuron-Tip": "77", "Cache-Control": "max-age=9", "X-Secret": "s", "Set-Cookie": "a=b" }).end("data"),
  });

  const { status, headers, text } = await ask("GET", "/sync/blocks?after=1");

  assert.deepEqual([status, text], [200, "data"]);
  assert.deepEqual(
    ["content-type", "content-encoding", "content-length", "x-neuron-tip", "cache-control", "x-secret", "set-cookie"].map((name) => headers[name]),
    ["application/x-ndjson", "gzip", "4", "77", "no-store", undefined, undefined]
  );
});

for (const [status, said] of [[202, "still working it out"], [404, "no such model"], [410, '{"from":900}'], [500, "a fault"]] as const) {
  test(`a node's ${status} reaches the operator as the node said it`, async (t) => {
    const { ask } = await open(t, { answer: (_req, res) => res.writeHead(status, { "Content-Type": "text/x-node" }).end(said) });

    const answer = await ask("GET", "/sync/blocks?after=1");

    assert.deepEqual([answer.status, answer.headers["content-type"], answer.text], [status, "text/x-node", said]);
  });
}

test("a node hears which encodings the operator takes, and none of the operator's other headers", async (t) => {
  const { ask, asked } = await open(t);

  await ask("GET", "/sync/blocks", { headers: { "Accept-Encoding": "gzip", Authorization: "Bearer x", "X-Neuron-Key": "k", Range: "bytes=1-" } });
  await ask("GET", "/sync/blocks");

  assert.deepEqual(asked.map(({ headers }) => headers["accept-encoding"]), ["gzip", "identity"]);
  assert.deepEqual(Object.keys(asked[0]?.headers ?? {}).sort(), ["accept-encoding", "connection", "host"]);
});

const NAME = "a".repeat(128);
const MODEL = address();
const PASSED = ["/sync", "/sync/genesis.json", "/sync/blocks", `/sync/file/programs/${NAME}`, "/sync/file/models/a_b-c.1.nllm", `/sync/check/${MODEL}`, `/sync/check/${"1".repeat(32)}`, `/sync/snapshot/${"9".repeat(20)}`];
const REFUSED = [
  "/sync/", "/sync/nope", "/sync/genesis.json/", "/sync/blocks/", "/sync/file/models/", `/sync/file/models/${NAME}a`, "/sync/file/keys/a", "/sync/file/models/a/b", "/sync/file/models/a%2Fb",
  "/sync/file/models/%61", `/sync/check/${"1".repeat(31)}`, `/sync/check/${"1".repeat(45)}`, "/sync/check/0OIl", `/sync/snapshot/${"9".repeat(21)}`, "/sync/snapshot/x", "/sync/snapshot/", "/sync/work/take", "/sync/upload/x",
];

test("only what an operator's node downloads is passed on", async (t) => {
  const { ask, asked } = await open(t);

  for (const at of PASSED) assert.equal((await ask("GET", at)).status, 200, at);

  assert.deepEqual(asked.map(({ url }) => url), PASSED);
});

test("any other address under /sync is refused for free, and the node isn't asked", async (t) => {
  const { ask, asked, costs } = await open(t);

  for (const at of REFUSED) {
    const { status, body } = await ask("GET", at);
    assert.deepEqual([status, body], [404, NONE], at);
  }

  assert.deepEqual([asked, costs], [[], []]);
});

test("a chain closed to operators says so at every address under /sync, for free", async (t) => {
  const { ask, asked, costs } = await served(t);

  for (const at of [...PASSED, ...REFUSED]) {
    const { status, body } = await ask("GET", at);
    assert.deepEqual([status, body], [404, CLOSED], at);
  }

  assert.deepEqual([asked, costs], [[], []]);
});

test("addresses that only look like /sync, and other methods, are nobody's", async (t) => {
  const { ask } = await open(t);

  for (const [method, at] of [["GET", "/syncs"], ["GET", "/Sync"], ["POST", "/sync"], ["POST", "/sync/blocks"], ["PUT", "/sync/blocks"], ["DELETE", "/sync/genesis.json"], ["OPTIONS", "/sync/blocks"]] as const) {
    const { status, text } = await ask(method, at);
    assert.deepEqual([status, text], [404, ""], `${method} ${at}`);
  }
});

for (const [given, passed] of [
  ["?after=3&limit=4&wait=20000", "?after=3&limit=4&wait=20000"],
  ["?wait=1&after=2", "?after=2&wait=1"],
  ["?after=3&after=4", "?after=3"],
  [`?after=${"1".repeat(20)}&limit=${"1".repeat(21)}`, `?after=${"1".repeat(20)}`],
  ["?after=-1&limit=1.5&wait=1e3&token=x", ""],
  ["?after=%33", "?after=3"],
  ["?after=", ""],
  ["?after=1?limit=2", "?after=1"],
] satisfies [given: string, passed: string][]) {
  test(`a request for blocks with ${given.slice(0, 40)} asks the node for ${passed.slice(0, 40) || "no numbers"}`, async (t) => {
    const { ask, asked } = await open(t);

    await ask("GET", `/sync/blocks${given}`);

    assert.equal(asked[0]?.url, `/sync/blocks${passed}`);
  });
}

test("numbers are passed on with a request for blocks and no other", async (t) => {
  const { ask, asked } = await open(t);

  await ask("GET", "/sync/snapshot/12?after=3");

  assert.equal(asked[0]?.url, "/sync/snapshot/12");
});

test("a file and a snapshot cost twenty calls, and everything else one", async (t) => {
  const { ask, costs } = await open(t);

  for (const at of ["/sync/file/programs/a", "/sync/file/models/a", "/sync/snapshot/1", "/sync", "/sync/genesis.json", "/sync/blocks", `/sync/check/${MODEL}`]) await ask("GET", at);

  assert.deepEqual(costs, [20, 20, 20, 1, 1, 1, 1].map((calls) => [CALLER, calls]));
});

test("an operator past the allowance is told to try again in a few seconds", async (t) => {
  const { ask, asked } = await open(t, { allowed: () => false });

  const { status, body } = await ask("GET", "/sync/blocks");

  assert.deepEqual([status, body, asked], [429, { error: "rate", message: "Too many requests; try again in a few seconds" }, []]);
});

test("a node that is down is answered 502, and leaves no download counted", async (t) => {
  const { ask } = await open(t, { nodeUrl: () => "http://127.0.0.1:1" });

  for (let i = 0; i < 6; i++) {
    const { status, body, headers } = await ask("GET", "/sync/snapshot/1");
    assert.deepEqual([status, body, headers["cache-control"]], [502, { error: "down", message: "The chain isn't answering right now" }, "no-store"]);
  }
});

test("a node that hangs up before it answers is answered 502", async (t) => {
  const { ask } = await open(t, { answer: (req) => req.socket.destroy() });

  const { status, body } = await ask("GET", "/sync/blocks");

  assert.deepEqual([status, body.error], [502, "down"]);
});

function holding() {
  const held: ServerResponse[] = [];
  const waiting: (() => void)[] = [];
  const hold = (_req: IncomingMessage, res: ServerResponse) => {
    held.push(res);
    waiting.splice(0).forEach((look) => look());
  };
  const until = async (count: number) => {
    while (held.length < count) await new Promise<void>((resolve) => waiting.push(resolve));
  };
  return { held, hold, until };
}

test("a request for blocks is held open until the node has some", async (t) => {
  const { held, hold, until } = holding();
  const { send } = await open(t, { answer: hold });

  const { answer } = send({ at: "/sync/blocks?after=5&wait=20000" });
  await until(1);
  held[0]?.end("a block at last");

  assert.equal((await answer).text, "a block at last");
});

test("what the node has sent so far reaches the operator before the rest is there", { timeout: 10_000 }, async (t) => {
  const { url } = await open(t, { answer: (_req, res) => res.writeHead(200).write("half") });

  const { body } = await fetch(`${url}/sync/snapshot/1`);
  assert.ok(body);
  const reader = body.getReader();
  const { value } = await reader.read();
  await reader.cancel();
  assert.ok(value);

  assert.equal(Buffer.from(value).toString(), "half");
});

test("an operator that hangs up ends the request to the node and gives its place to the next one", { timeout: 10_000 }, async (t) => {
  const { held, hold, until } = holding();
  const { send, ask } = await open(t, { answer: hold });
  const four = Array.from({ length: 4 }, () => send({ at: "/sync/snapshot/1" }));
  four.forEach(({ answer }) => answer.catch(() => {}));
  await until(4);
  assert.deepEqual((({ status, body }) => [status, body])(await ask("GET", "/sync/file/models/a")), [429, BUSY]);

  const closed = Promise.race(held.map((res) => new Promise<void>((resolve) => res.on("close", resolve))));
  four[0]?.req.destroy();
  await closed;
  const next = send({ at: "/sync/snapshot/2" });
  await until(5);
  held[4]?.end("the fifth");

  assert.equal((await next.answer).text, "the fifth");
});

test("a download refused because others are running still costs its twenty calls", { timeout: 10_000 }, async (t) => {
  const { hold, until } = holding();
  const { send, ask, costs } = await open(t, { answer: hold });
  for (let i = 0; i < 4; i++) send({ at: "/sync/snapshot/1" }).answer.catch(() => {});
  await until(4);

  await ask("GET", "/sync/snapshot/1");

  assert.equal(costs.length, 5);
});

test("a download the node cuts off ends the operator's request too", { timeout: 10_000 }, failsUntilFixed("a download the node cuts off part way leaves the operator waiting, and keeps its place among the four", async (t: TestContext) => {
  const { url } = await open(t, {
    answer: (_req, res) => {
      res.writeHead(200, { "Content-Length": "100" });
      res.write("half", () => res.destroy());
    },
  });

  const r = await fetch(`${url}/sync/snapshot/1`, { signal: AbortSignal.timeout(1500) });

  await assert.rejects(r.text(), { name: "TypeError" });
}));
