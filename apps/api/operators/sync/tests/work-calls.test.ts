import test from "node:test";
import assert from "node:assert/strict";
import type { ServerResponse } from "node:http";
import { address, CALLER, served } from "../../tests/fixtures/served.ts";

const KB = 1024;
const MOST = { take: 64 * KB, words: 4096 * KB, answers: 4096 * KB, checked: 4096 * KB, cards: 64 * KB, invite: 64 * KB, join: KB, requests: KB, link: 2 * KB, unblock: 64 * KB };
const RATE = { error: "rate", message: "Too many requests; try again in a few seconds" };
const JOINS = { error: "rate", message: "This address has asked to join a few times already. Try again in an hour." };

const tooLong = (bytes: number) => ({ error: "size", message: `A call is 1 to ${bytes} bytes, and says how long it is.` });

for (const [call, bytes] of Object.entries(MOST)) {
  test(`a call to ${call} of ${bytes} bytes reaches the node whole`, async (t) => {
    const { ask, asked } = await served(t);

    const { status } = await ask("POST", `/sync/work/${call}`, { body: Buffer.alloc(bytes, "w"), headers: { "Content-Length": bytes } });

    assert.deepEqual([status, asked[0]?.bytes.length, asked[0]?.url], [200, bytes, `/sync/work/${call}`]);
  });

  test(`a call to ${call} that says it is one byte longer is refused before it is read`, async (t) => {
    const { send, asked } = await served(t);

    const { req, answer } = send({ method: "POST", at: `/sync/work/${call}`, length: bytes + 1, body: "w" });
    const { status, text } = await answer;
    req.destroy();

    assert.deepEqual([status, JSON.parse(text), asked], [413, tooLong(bytes), []]);
  });
}

for (const [what, given] of [
  ["empty", { headers: { "Content-Length": 0 } }],
  ["sent in pieces, without its length", { body: "words", headers: { "Transfer-Encoding": "chunked" } }],
] as const) {
  test(`a call that is ${what} is refused with how long it may be`, async (t) => {
    const { ask, asked, costs } = await served(t);

    const { status, body } = await ask("POST", "/sync/work/take", given);

    assert.deepEqual([status, body, asked, costs], [413, tooLong(64 * KB), [], [[CALLER, 1]]]);
  });
}

test("the node gets the key, the signature and the text as they were sent, and nothing else the machine says", async (t) => {
  const { ask, asked } = await served(t);
  const text = 'Neuron Network: work\n{"v":1,"call":{}}\u0000\ufffd';

  await ask("POST", "/sync/work/take?x=1", { body: text, headers: { "Content-Length": Buffer.byteLength(text), "X-Neuron-Key": "k", "X-Neuron-Signature": "s", Authorization: "Bearer x", "Content-Type": "text/x-machine" } });

  const [call] = asked;
  assert.ok(call);
  const { url, headers, bytes } = call;
  assert.deepEqual([url, bytes.toString("utf8"), headers["x-neuron-key"], headers["x-neuron-signature"], headers["content-length"]], ["/sync/work/take", text, "k", "s", String(Buffer.byteLength(text))]);
  assert.deepEqual(Object.keys(headers).sort(), ["connection", "content-length", "host", "x-neuron-key", "x-neuron-signature"]);
});

test("the node hears which neuron-node calls, and of no other program", async (t) => {
  const { ask, asked } = await served(t);

  for (const software of ["neuron-node 0.1.0", "neuron-node 0.1.0 on someones-mac", "curl/8.7.1"]) {
    await ask("POST", "/sync/work/take", { body: "{}", headers: { "Content-Length": 2, "User-Agent": software } });
  }

  assert.deepEqual(asked.map(({ headers }) => headers["user-agent"]), ["neuron-node 0.1.0", undefined, undefined]);
});

for (const [status, type, said] of [[200, "application/json", '{"requests":[]}'], [204, undefined, ""], [403, "application/json", '{"error":"key","message":"Not listed."}'], [503, "text/plain", "later"]] as const) {
  test(`a node's ${status} to a call comes back with its type and its words, never cached`, async (t) => {
    const { ask } = await served(t, { answer: (_req, res) => res.writeHead(status, { ...(type ? { "Content-Type": type } : {}), "X-Secret": "s" }).end(said) });

    const { headers, ...answer } = await ask("POST", "/sync/work/take", { body: "{}", headers: { "Content-Length": 2 } });

    assert.deepEqual([answer.status, headers["content-type"], answer.text, headers["cache-control"], headers["x-secret"]], [status, type, said, "no-store", undefined]);
  });
}

test("a call for work is held open until the node has some", async (t) => {
  let release = (_held: ServerResponse): void => {};
  const arrived = new Promise<ServerResponse>((resolve) => (release = resolve));
  const { send } = await served(t, { answer: (_req, res) => release(res) });

  const { answer } = send({ method: "POST", at: "/sync/work/take", body: "{}", headers: { "Content-Length": 2 } });
  (await arrived).end("work at last");

  assert.equal((await answer).text, "work at last");
});

test("a machine that hangs up while it waits ends the call to the node", { timeout: 10_000 }, async (t) => {
  let release = (_held: ServerResponse): void => {};
  const arrived = new Promise<ServerResponse>((resolve) => (release = resolve));
  const { send } = await served(t, { answer: (_req, res) => release(res) });

  const { req, answer } = send({ method: "POST", at: "/sync/work/take", body: "{}", headers: { "Content-Length": 2 } });
  answer.catch(() => {});
  const held = await arrived;
  const closed = new Promise<void>((resolve) => held.on("close", resolve));
  req.destroy();

  await closed;
});

test("a node that is down is answered 502 to every call", async (t) => {
  const { ask } = await served(t, { nodeUrl: () => "http://127.0.0.1:1" });

  for (const call of Object.keys(MOST)) {
    const { status, body } = await ask("POST", `/sync/work/${call}`, { body: "{}", headers: { "Content-Length": 2 } });
    assert.deepEqual([status, body], [502, { error: "down", message: "The chain isn't answering right now" }], call);
  }
});

test("calls nobody may make from outside, and near misses, are nobody's address", async (t) => {
  const { ask, asked } = await served(t);

  for (const at of ["/sync/work", "/sync/work/", "/sync/work/gate", "/sync/work/take/", "/sync/work/Take", "/sync/work/tak%65", "/x/sync/work/take"]) {
    const { status, text } = await ask("POST", at, { body: "{}" });
    assert.deepEqual([status, text], [404, ""], at);
  }

  assert.deepEqual(asked, []);
});

test("a chain without the lane refuses every call for free", async (t) => {
  const { ask, costs } = await served(t, { lane: false });

  for (const call of Object.keys(MOST)) {
    const { status, body } = await ask("POST", `/sync/work/${call}`, { body: "{}" });
    assert.deepEqual([status, body], [404, { error: "lane", message: "This chain doesn't have the model lane." }], call);
  }

  assert.deepEqual(costs, []);
});

test("a machine past the allowance is told to try again in a few seconds", async (t) => {
  const { ask } = await served(t, { allowed: () => false });

  const { status, body } = await ask("POST", "/sync/work/take", { body: "{}" });

  assert.deepEqual([status, body], [429, RATE]);
});

test("a sixth request to join within the hour is told to come back in an hour, and another address isn't", async (t) => {
  const { ask, asked } = await served(t);
  const join = (from: string) => ask("POST", "/sync/work/join", { body: "{}", headers: { "Content-Length": 2, "X-Real-IP": from } });
  for (let i = 0; i < 5; i++) assert.equal((await join("1.1.1.1")).status, 200);

  const { status, body } = await join("1.1.1.1");

  assert.deepEqual([status, body, (await join("2.2.2.2")).status, asked.length], [429, JOINS, 200, 6]);
});

test("only a real address that the node answered is remembered as asking for work", async (t) => {
  const noted: [key: string, at: string][] = [];
  const lastAsked = { note: (key: string, at: number) => noted.push([key, typeof at]), last: () => null };
  const { ask } = await served(t, { lastAsked });
  const key = address();

  for (const said of [key, "not an address", ""]) await ask("POST", "/sync/work/take", { body: "{}", headers: { "Content-Length": 2, "X-Neuron-Key": said } });

  assert.deepEqual(noted, [[key, "number"]]);
});
