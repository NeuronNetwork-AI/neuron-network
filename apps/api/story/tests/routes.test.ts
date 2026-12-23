import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { stopTaking } from "../../http/index.ts";
import { createApi, logOf } from "../../contract/index.ts";
import { openFeed, storyRoutes } from "../index.ts";
import type { StoryParts } from "../index.ts";
import { found } from "../../../../tests/shared/found.ts";
import { openAsks } from "../asks/log.ts";
import { AskError } from "../asks/refusals.ts";
import { AskAnswers } from "../schemas.ts";

type Steps = NonNullable<StoryParts["asks"]>;

const LIMIT = { timeout: 20_000 };
const LOGS = [
  { at: "/feed/ask", key: "asks", name: "asks", none: "No questions have been asked here." },
  { at: "/feed/story", key: "story", name: "story", none: "The story has no record here yet." },
  { at: "/feed/pages", key: "pages", name: "pages", none: "No pages of the story have been posted to Solana from here." },
];
const FAILED = { error: "server", message: "Something went wrong here. Try again in a moment." };
const NO_FILES = { asks: null, story: null, pages: null };

const answering = (seen: unknown[] = []) => ({
  prepare: (body, client) => { seen.push(["prepare", body, client]); return { sign: "text" }; },
  submit: (body, client) => { seen.push(["submit", body, client]); return { ok: true }; },
}) as Steps;
const quietFeed: StoryParts["feed"] = { keepOpen: () => {}, follow: (_req, res, hello) => res.writeHead(200).end(JSON.stringify(hello())) };

async function served(t: TestContext, deps: Partial<StoryParts> = {}) {
  const costs: [string, number][] = [];
  const said: string[] = [];
  const story = storyRoutes({ allowed: (client, calls) => costs.push([client, calls]) > 0, files: NO_FILES, asks: null, feed: quietFeed, hello: () => ({ type: "hello" }), ...deps });
  const api = createApi({ features: [story], log: (line) => said.push(line) });
  await api.ready();
  const server = http.createServer((req, res) => api.answer(req, res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const call = async (method: string, at: string, body: string | null = null, headers: Record<string, string> = { "x-real-ip": "9.9.9.9" }) => {
    const r = await fetch(`http://127.0.0.1:${port}${at}`, { method, body, headers });
    const text = await r.text();
    const answers: Record<number, unknown> = method === "POST" && at === "/feed/ask" ? AskAnswers : logOf("Asks").response;
    const answer = answers[r.status];
    if (r.status !== 200 && text) {
      assert.ok(answer instanceof z.ZodType);
      answer.parse(JSON.parse(text));
    }
    return { status: r.status, headers: r.headers, body: r.headers.get("content-type") === "application/json" ? JSON.parse(text) : text };
  };
  const answered = async (...request: Parameters<typeof call>) => {
    const r = await call(...request);
    return [r.status, r.body];
  };
  return { call, said: answered, ask: (body: string) => answered("POST", "/feed/ask", body), logged: said, costs, server, port };
}

function logFile(t: TestContext, text: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-story-routes-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "log.jsonl");
  fs.writeFileSync(file, text);
  return file;
}

test("a question goes to the step its body asks for, and costs nothing of the allowance", LIMIT, async (t) => {
  const seen: unknown[] = [];
  const { ask, costs } = await served(t, { allowed: () => false, asks: answering(seen) });
  assert.deepEqual(await ask('{"wallet":"w"}'), [200, { sign: "text" }]);
  assert.deepEqual(await ask('{"message":"m","signature":""}'), [200, { ok: true }]);
  assert.deepEqual(seen, [["prepare", { wallet: "w" }, "9.9.9.9"], ["submit", { message: "m", signature: "" }, "9.9.9.9"]]);
  assert.deepEqual(costs, []);
});

test("while questions are off, a post is told so and the log can still be read", LIMIT, async (t) => {
  const { said, ask } = await served(t, { files: { ...NO_FILES, asks: logFile(t, '{"a":1}\n') } });
  assert.deepEqual(await ask("{}"), [404, { error: "closed", message: "Questions aren't open right now." }]);
  assert.deepEqual(await said("GET", "/feed/ask"), [200, '{"a":1}\n']);
});

test("a question is one JSON object of at most 4,096 bytes", LIMIT, async (t) => {
  const { ask } = await served(t, { asks: answering() });
  const sized = (bytes: number) => JSON.stringify({ wallet: "x".repeat(bytes - '{"wallet":""}'.length) });
  const NOT_ONE = [400, { error: "body", message: "That isn't a question this page made. Send it again." }];
  assert.equal((await ask(sized(4096)))[0], 200);
  assert.deepEqual(await ask(sized(4097)), [413, { error: "size", message: "That's too long to be a question." }]);
  assert.deepEqual(await ask("nope"), NOT_ONE);
  assert.deepEqual(await ask("[]"), NOT_ONE);
});

test("a reader is told why their question was turned down, and when to ask again", LIMIT, async (t) => {
  const prepare = () => { throw new AskError("wait", "In a minute.", 60); };
  const { ask } = await served(t, { asks: { ...answering(), prepare } });
  assert.deepEqual(await ask("{}"), [429, { error: "wait", message: "In a minute.", retryIn: 60 }]);
});

test("an error nobody expected is logged, answers 500 and keeps the server up", LIMIT, async (t) => {
  const { ask, logged } = await served(t, { asks: { ...answering(), prepare: () => { throw new Error("boom"); } } });
  assert.deepEqual(await ask("{}"), [500, FAILED]);
  assert.match(logged.join("\n"), /^POST \/feed\/ask failed: Error: boom/);
  assert.deepEqual(await ask('{"signature":"s"}'), [200, { ok: true }]);
});

for (const { at, key, name, none } of LOGS) {
  test(`GET ${at} gives the whole lines of its own log from a byte on, for ten calls`, LIMIT, async (t) => {
    const file = logFile(t, '{"a":1}\n{"b":2}\n{"half');
    const { call, said, costs } = await served(t, { files: { ...NO_FILES, [key]: file } });
    const all = await call("GET", at);
    assert.deepEqual([all.status, all.body, all.headers.get(`x-${name}-next`), all.headers.get(`x-${name}-size`)], [200, '{"a":1}\n{"b":2}\n', "16", "22"]);
    assert.deepEqual(await said("GET", `${at}?from=8`), [200, '{"b":2}\n']);
    assert.equal((await said("GET", `${at}?from=23`))[0], 416);
    assert.deepEqual(costs, [["9.9.9.9", 10], ["9.9.9.9", 10], ["9.9.9.9", 10]]);
  });

  test(`GET ${at} says so when there is no log, and when a caller asks too often`, LIMIT, async (t) => {
    const without = await served(t);
    assert.deepEqual(await without.said("GET", at), [404, { error: "none", message: none }]);
    const busy = await served(t, { allowed: () => false, files: { ...NO_FILES, [key]: logFile(t, "{}\n") } });
    assert.deepEqual(await busy.said("GET", at), [429, { error: "rate", message: "Too many requests; try again in a few seconds" }]);
  });
}

test("the feed answers any method with who the story says it is, and the logs only GET", LIMIT, async (t) => {
  const { said, costs } = await served(t);
  for (const method of ["GET", "POST", "DELETE"]) assert.deepEqual(await said(method, "/feed"), [200, '{"type":"hello"}']);
  for (const [method, at] of [["PUT", "/feed/ask"], ["POST", "/feed/story"], ["POST", "/feed/pages"], ["GET", "/feed/"], ["GET", "/feed/asks"]] as const) {
    assert.deepEqual(await said(method, at), [404, ""], `${method} ${at}`);
  }
  assert.deepEqual(costs, []);
});

const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";
const NOW = Date.parse("2026-12-06T12:00:00.000Z");
const reader = (n: number) => Keypair.fromSeed(new Uint8Array(32).fill(n));
const signedBy = (kp: Keypair, message: string) => JSON.stringify({ message, signature: Buffer.from(ed25519.sign(Buffer.from(message), kp.secretKey.slice(0, 32))).toString("base64") });
const messageOf = ({ kp = reader(1), to = "Lily", text = "What is it?", chain = CHAIN, time = "2026-12-06T12:00:00.000Z" }: { kp?: Keypair; to?: string; text?: string; chain?: string; time?: string } = {}) =>
  `Neuron Network: a question for the live story\n\nTo: ${to}\nQuestion: ${text}\n\nWallet: ${kp.publicKey.toBase58()}\nChain: ${chain}\nTime: ${time}\n\nSigning this costs nothing and moves no funds. The question is public.`;

async function openForQuestions(t: TestContext) {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const asks = openAsks({ file: null, cast: [{ id: "lily", name: "Lily" }, { id: "narrator", name: "Narrator" }], chain: CHAIN, saved: null, onNoted: () => {}, emit: () => {} });
  const { call } = await served(t, { asks });
  const post = async (body: string | object, from = "9.9.9.9") => {
    const { status, body: said } = await call("POST", "/feed/ask", typeof body === "string" ? body : JSON.stringify(body), { "x-real-ip": from });
    return [status, said];
  };
  return { asks, post, askFrom: (n: number, from?: string) => post(signedBy(reader(n), messageOf({ kp: reader(n) })), from) };
}

test("a reader signs exactly this text, and learns how many questions are ahead of theirs", LIMIT, async (t) => {
  const { post, askFrom } = await openForQuestions(t);
  await askFrom(2);

  assert.deepEqual(await post({ wallet: reader(1).publicKey.toBase58(), to: "lily", text: "  What   is it? " }), [200, { sign: messageOf() }]);
  const [status, { id, ...taken }] = await post(signedBy(reader(1), messageOf()));

  assert.deepEqual([status, taken], [200, { ok: true, to: "lily", ahead: 1 }]);
  assert.match(id, /^[\w-]{12}$/);
});

test("each question that can't be taken is refused with its own code and words", LIMIT, async (t) => {
  const { post } = await openForQuestions(t);
  const wallet = reader(1).publicKey.toBase58();
  const message = messageOf();
  const refused = (code: string, words: string) => [400, { error: code, message: words }];
  const LENGTH = refused("text", "Write a question of 3 to 100 characters.");
  const NOT_OURS = refused("message", "That isn't a question this page made. Send it again.");

  assert.deepEqual(await post({ wallet: "nobody", to: "lily", text: "What is it?" }), refused("wallet", "That isn't a Solana wallet address."));
  assert.deepEqual(await post({ wallet, to: "bob", text: "What is it?" }), refused("to", "Pick who the question is for."));
  assert.deepEqual(await post({ wallet, to: "lily", text: "hi" }), LENGTH);
  assert.deepEqual(await post({ wallet, to: "lily" }), LENGTH);
  assert.deepEqual(await post({ wallet, to: "lily", text: "hi @lily" }), refused("text", "Use letters, numbers and simple punctuation only."));
  assert.deepEqual(await post({ wallet, to: "lily", text: "is there a token" }), refused("blocked", "That question can't go into the story. Try another one."));
  assert.deepEqual(await post({ message: "What is it?", signature: "s" }), NOT_OURS);
  assert.deepEqual(await post(signedBy(reader(1), messageOf({ text: "What  is it?" }))), NOT_OURS);
  assert.deepEqual(await post(signedBy(reader(1), messageOf({ to: "lily" }))), refused("to", "Pick who the question is for."));
  assert.deepEqual(await post(signedBy(reader(1), messageOf({ chain: wallet }))), refused("chain", "That question was signed for another chain. Send it again."));
  assert.deepEqual(await post(signedBy(reader(2), message)), refused("signature", "The signature doesn't match the wallet."));
  assert.deepEqual(await post({ message, signature: 7 }), refused("signature", "The signature doesn't match the wallet."));
  for (const time of ["2026-12-06T11:54:59.999Z", "2026-12-06T12:01:00.001Z"]) {
    assert.deepEqual(await post(signedBy(reader(1), messageOf({ time }))), refused("stale", "That took too long to sign. Send it again."), time);
  }
  for (const [kp, time] of [[reader(3), "2026-12-06T11:55:00.000Z"], [reader(4), "2026-12-06T12:01:00.000Z"]] as const) {
    assert.equal((await post(signedBy(kp, messageOf({ kp, time }))))[0], 200, time);
  }
});

test("a reader who asks too much is refused with its own code and words, and told when to come back", LIMIT, async (t) => {
  const { asks, post, askFrom } = await openForQuestions(t);
  const again = () => post({ wallet: reader(1).publicKey.toBase58(), to: "lily", text: "And then?" });

  await askFrom(1);
  assert.deepEqual(await askFrom(1), [400, { error: "again", message: "That question was already sent." }]);
  assert.deepEqual(await again(), [429, { error: "busy", message: "Your last question is still waiting for its answer." }]);
  asks.answered(found(asks.pick(["lily"])), { n: 1, who: "lily", line: "A kite!" });
  assert.deepEqual(await again(), [429, { error: "wait", message: "You can ask again in 3 minutes.", retryIn: 180 }]);
  t.mock.timers.setTime(NOW + 120_001);
  assert.deepEqual(await again(), [429, { error: "wait", message: "You can ask again in a minute.", retryIn: 60 }]);
  t.mock.timers.setTime(NOW);
  for (let n = 2; n <= 6; n++) await askFrom(n);
  assert.deepEqual(await askFrom(7), [429, { error: "rate", message: "That's a lot of questions from one place. Try again in a few minutes." }]);
  for (let n = 7; n <= 31; n++) assert.equal((await askFrom(n, `1.1.1.${n}`))[0], 200, String(n));
  assert.deepEqual(await askFrom(32, "2.2.2.2"), [429, { error: "full", message: "A lot of questions are waiting. Try again in a few minutes." }]);
});

function watch(t: TestContext, port: number, { method = "GET", at = "/feed", headers = {} }: { method?: string; at?: string; headers?: Record<string, string> } = {}) {
  let text = "";
  const req = http.request({ port, path: at, method, headers, agent: false });
  t.after(() => req.destroy());
  const opened = new Promise<http.IncomingMessage>((resolve, reject) => req.on("response", resolve).on("error", reject));
  const ended = opened.then((res) => new Promise<string>((resolve) => res.on("data", (part) => { text += part; }).on("end", () => resolve("ended")).on("error", () => resolve("cut"))));
  req.end();
  const until = async (words: string) => {
    while (!text.includes(words)) {
      t.signal.throwIfAborted();
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    return text;
  };
  return { opened, ended, until, leave: () => req.destroy() };
}

test("a viewer hears who tells the story, what they missed and then each event, and hears it again where they left off", LIMIT, async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const feed = openFeed();
  const { port } = await served(t, { feed, hello: () => ({ type: "hello", chain: 1 }) });
  feed.emit({ type: "skip", n: 1, who: "ben" });

  const viewer = watch(t, port);
  const { statusCode, headers } = await viewer.opened;
  await viewer.until("id: 1");
  feed.emitLive({ type: "work", n: 2, phase: "reading", txs: 1, again: false });
  feed.emit({ type: "skip", n: 2, who: "max" });

  const { date, ...told } = headers;
  assert.deepEqual([statusCode, told], [200, { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no", "transfer-encoding": "chunked" }]);
  const SECOND = 'id: 2\ndata: {"type":"skip","n":2,"who":"max","t":0,"seq":2}\n\n';
  assert.equal(await viewer.until("id: 2\n"), `retry: 3000\n\ndata: {"type":"hello","chain":1,"resume":false}\n\nid: 1\ndata: {"type":"skip","n":1,"who":"ben","t":0,"seq":1}\n\ndata: {"type":"work","n":2,"phase":"reading","txs":1,"again":false,"t":0}\n\n${SECOND}`);
  for (const back of [{ headers: { "last-event-id": "1" } }, { at: "/feed?last=1" }]) {
    assert.equal(await watch(t, port, back).until("id: 2\n"), `retry: 3000\n\ndata: {"type":"hello","chain":1,"resume":true}\n\n${SECOND}`);
  }
});

test("the live feed opens for every method, whatever is posted to it", LIMIT, async (t) => {
  const { port } = await served(t, { feed: openFeed() });
  for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "TRACE", "PROPFIND", "QUERY"]) {
    const { statusCode, headers } = await watch(t, port, { method }).opened;
    assert.deepEqual([statusCode, headers["content-type"]], [200, "text/event-stream"], method);
  }
  const posted = await fetch(`http://127.0.0.1:${port}/feed`, { method: "POST", body: "x".repeat(9000), signal: t.signal });
  assert.equal(posted.status, 200);
  await posted.body?.cancel();
});

test("a viewer is told something went wrong, and not left waiting, when the story can't say who tells it", LIMIT, async (t) => {
  const feed = openFeed();
  const { said, logged } = await served(t, { feed, hello: () => { throw new Error("the chain is gone"); } });
  assert.deepEqual(await said("GET", "/feed"), [500, FAILED]);
  assert.match(logged.join("\n"), /^GET \/feed failed: Error: the chain is gone/);
  assert.equal(feed.clients.size, 0);
});

test("a viewer who leaves is forgotten, and the others' streams end when the server stops", LIMIT, async (t) => {
  const feed = openFeed();
  const { port, server } = await served(t, { feed });
  const [stays, leaves] = [watch(t, port), watch(t, port)];
  await Promise.all([stays.until("resume"), leaves.until("resume")]);
  assert.equal(feed.clients.size, 2);

  leaves.leave();
  await leaves.ended;
  while (feed.clients.size > 1) await new Promise((resolve) => setTimeout(resolve, 5));
  const stopped = new Promise((resolve) => server.once("close", resolve));
  stopTaking(server, feed.clients);

  assert.equal(await stays.ended, "ended");
  await stopped;
  assert.equal(feed.clients.size, 0);
});

test("a viewer of a quiet story hears a ping, so the stream isn't closed on them", LIMIT, async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { port } = await served(t, { feed: openFeed() });
  const viewer = watch(t, port);
  await viewer.until("resume");
  t.mock.timers.tick(15_000);
  assert.match(await viewer.until(": ping"), /: ping\n\n$/);
});
