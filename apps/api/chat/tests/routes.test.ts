import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { z } from "zod";
import { createApi } from "../../contract/index.ts";
import type { Room } from "../chat-rooms.ts";
import { chatRoutes, ChatRooms } from "../index.ts";
import type { ChatParts } from "../index.ts";
import { ChatError } from "../refusals.ts";
import { ChatState, ChatStateAnswers, SentAnswers, StreamAnswers } from "../schemas.ts";
import type { ChatEvent } from "../schemas.ts";

const ANSWERS: Record<string, Record<number, unknown>> = { "GET /feed/chat": ChatStateAnswers, "POST /feed/chat": SentAnswers, "GET /feed/chat/events": StreamAnswers };
const STATE: ChatState = { open: 3, waiting: 2, writing: 2, replies: 40, textMax: 500, maxNew: 192, models: [{ id: "m", name: "M", line: "A line." }] };

const NEW_CHAT = { chat: null, text: "Hi", client: "9.9.9.9", model: null, pass: null };
const CLOSED = { error: "closed", message: "The terminal isn't open right now." };
const TOO_MANY = { error: "rate", message: "Too many requests; try again in a few seconds" };
const FAILED = { error: "server", message: "Something went wrong here. Try again in a moment." };
const SIGN_IN = { error: "pass", message: "Sign in with your wallet again to use this model." };

class GateRefusal extends Error {
  declare readonly code: string;
  declare readonly status: number;
  declare readonly retryIn: number | undefined;

  constructor(code: string, status: number, message: string, retryIn?: number) {
    super(message);
    Object.assign(this, { code, status, retryIn });
  }
}

type OpenChats = NonNullable<ChatParts["chats"]>;

const answering = (seen: unknown[] = []): OpenChats => ({
  info: () => STATE,
  send: async (sent) => { seen.push(sent); return { chat: "c", turn: 1, ahead: 0 }; },
  watch: () => null,
});
const failing = (error: Error): OpenChats => ({ ...answering(), send: async () => { throw error; } });

async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 500 && !done(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(done(), `never happened: ${done}`);
}

type Heard = { status: number | undefined; headers: http.IncomingHttpHeaders; text: string; ended: boolean; leave: () => void };

async function served(t: TestContext, deps: Partial<ChatParts> = {}) {
  const costs: [string, number][] = [];
  const writes: string[] = [];
  const said: string[] = [];
  const chat = chatRoutes({ allowed: (client, calls) => costs.push([client, calls]) > 0, chats: null, refusedByGate: (e) => e instanceof GateRefusal, ...deps });
  const api = createApi({ features: [chat], log: (line) => said.push(line) });
  await api.ready();
  const server = http.createServer((req, res) => {
    const write: (text: string) => boolean = res.write;
    res.write = (text: string) => { writes.push(text); return write.call(res, text); };
    res.setHeader("access-control-allow-origin", "https://a.page");
    api.answer(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const headers = { "x-real-ip": "9.9.9.9" };
  const call = async (method: string, at: string, body: string | null = null): Promise<[number, unknown, Headers]> => {
    const r = await fetch(base + at, { method, body, headers });
    const text = await r.text();
    if (r.headers.get("content-type") !== "application/json") return [r.status, text, r.headers];
    const answer: unknown = JSON.parse(text);
    const contract = ANSWERS[`${method} ${at.split("?")[0]}`]?.[r.status];
    assert.ok(contract instanceof z.ZodType);
    contract.parse(answer);
    return [r.status, answer, r.headers];
  };
  const post = async (body: unknown) => (await call("POST", "/feed/chat", typeof body === "string" ? body : JSON.stringify(body))).slice(0, 2);
  const stream = (at: string) => new Promise<Heard>((resolve, reject) => {
    const req = http.get(base + at, { headers }, (res) => {
      const heard: Heard = { status: res.statusCode, headers: res.headers, text: "", ended: false, leave: () => req.destroy() };
      res.setEncoding("utf8").on("data", (d: string) => { heard.text += d; }).on("end", () => { heard.ended = true; }).on("error", () => {});
      resolve(heard);
    });
    req.on("error", reject);
  });
  return { base, server, call, post, stream, costs, writes, said };
}

function conversation() {
  const c = { asked: [] as string[], stopped: 0, tell: (_event: object): void => {} };
  const chats: OpenChats = {
    ...answering(),
    watch: (id, write) => {
      c.asked.push(id);
      c.tell = write as (event: object) => void;
      c.tell({ type: "hello", chat: id });
      return () => { c.stopped += 1; };
    },
  };
  return Object.assign(c, { chats });
}

function gatedRooms(sent: unknown[] = []) {
  const room = (id: string, holders: boolean): Room => ({
    id,
    name: id,
    line: "A line.",
    holders,
    chats: { has: (chat) => chat === `chat-${id}`, info: () => ({ open: 0, waiting: 0, writing: 0, replies: 0, textMax: 500, maxNew: 192 }), send: (...s) => { sent.push([id, ...s]); return { chat: `chat-${id}`, turn: 1, ahead: 0 }; }, watch: () => null, sweep: () => {} },
  });
  const passes = {
    rule: () => ({}),
    check: async (pass: unknown) => { if (pass !== "good") throw new GateRefusal("pass", 401, "Sign in with your wallet again to use this model."); },
    sweep: () => {},
  };
  return new ChatRooms([room("free", false), room("kept", true)], { live: () => new Set(["free", "kept"]), passes });
}

test("anyone can ask how busy the terminal is, for one call", async (t) => {
  const { call, costs } = await served(t, { chats: answering() });
  const [status, body, headers] = await call("GET", "/feed/chat");
  assert.deepEqual([status, body], [200, STATE]);
  assert.equal(headers.get("cache-control"), "no-store");
  assert.deepEqual(costs, [["9.9.9.9", 1]]);
});

test("a message is sent for two calls, with its conversation, model, pass and sender", async (t) => {
  const seen: unknown[] = [];
  const { post, costs } = await served(t, { chats: answering(seen) });
  assert.deepEqual(await post({ text: "Hi", chat: "c", model: "m", pass: "p" }), [200, { chat: "c", turn: 1, ahead: 0 }]);
  assert.deepEqual(seen, [{ chat: "c", text: "Hi", client: "9.9.9.9", model: "m", pass: "p" }]);
  assert.deepEqual(costs, [["9.9.9.9", 2]]);
});

test("a message without a conversation opens a new one, and a model or pass that isn't text counts as none", async (t) => {
  const seen: unknown[] = [];
  const { post } = await served(t, { chats: answering(seen) });
  await post({ text: "Hi" });
  await post({ text: "Hi", chat: null, model: { id: "m" }, pass: ["good"] });
  assert.deepEqual(seen, [NEW_CHAT, NEW_CHAT]);
});

test("every address is turned down for free while the terminal is closed", async (t) => {
  const { call, costs } = await served(t);
  for (const [method, at] of [["GET", "/feed/chat"], ["POST", "/feed/chat"], ["GET", "/feed/chat/events?chat=c"]] as const) {
    assert.deepEqual((await call(method, at)).slice(0, 2), [404, CLOSED], `${method} ${at}`);
  }
  assert.deepEqual(costs, []);
});

test("a caller past the allowance is turned down before anything runs", async (t) => {
  const seen: unknown[] = [];
  const { call, post } = await served(t, { allowed: () => false, chats: { ...answering(seen), watch: (id) => { seen.push(id); return null; } } });
  assert.deepEqual((await call("GET", "/feed/chat")).slice(0, 2), [429, TOO_MANY]);
  assert.deepEqual((await call("GET", "/feed/chat/events?chat=c")).slice(0, 2), [429, TOO_MANY]);
  assert.deepEqual(await post({ text: "Hi" }), [429, { error: "rate", message: "That's a lot at once from one place. Try again in a few seconds.", retryIn: 10 }]);
  assert.deepEqual(seen, []);
});

test("a post holds one JSON object of at most 4,096 bytes", async (t) => {
  const { post } = await served(t, { chats: answering() });
  const sized = (bytes: number) => JSON.stringify({ text: "x".repeat(bytes - '{"text":""}'.length) });
  const notOurs = [400, { error: "body", message: "That isn't a message this page made. Send it again." }];
  assert.equal((await post(sized(4096)))[0], 200);
  assert.deepEqual(await post(sized(4097)), [413, { error: "size", message: "That message is too long to send." }]);
  assert.deepEqual(await post("nope"), notOurs);
  assert.deepEqual(await post("[]"), notOurs);
});

test("a page may send a message without saying it is JSON, and fields nobody asked for change nothing", async (t) => {
  const seen: unknown[] = [];
  const { base } = await served(t, { chats: answering(seen) });
  for (const headers of [{}, { "content-type": "text/plain" }, { "content-type": "application/json" }, { "content-type": "nonsense" }]) {
    const answer = await fetch(`${base}/feed/chat`, { method: "POST", headers: { "x-real-ip": "9.9.9.9", ...headers }, body: '{"text":"Hi","__proto__":{"model":"m"},"client":"8.8.8.8"}' });
    assert.equal(answer.status, 200, JSON.stringify(headers));
  }
  assert.deepEqual(seen, Array(4).fill(NEW_CHAT));
});

test("a caller who hangs up part way through a message sends nothing on, and the server stays up", async (t) => {
  const seen: unknown[] = [];
  const { base, call, costs, said } = await served(t, { chats: answering(seen) });
  const { hostname, port } = new URL(base);
  const cut = http.request({ hostname, port, method: "POST", path: "/feed/chat", headers: { "content-length": 100, "x-real-ip": "9.9.9.9" } });
  cut.on("error", () => {});
  cut.write('{"text":"H');
  await until(() => costs.length === 1);
  cut.destroy();
  assert.equal((await call("GET", "/feed/chat"))[0], 200);
  assert.deepEqual([seen, said], [[], []]);
});

test("a reader is told why a message was turned down, and when to come back", async (t) => {
  const { post } = await served(t, { chats: failing(new ChatError("full")) });
  assert.deepEqual(await post({ text: "Hi" }), [503, { error: "full", message: "Too many people are talking to the model right now. Try again in a minute.", retryIn: 60 }]);
});

test("the gate's refusal reaches the reader in its own words", async (t) => {
  const { post } = await served(t, { chats: failing(new GateRefusal("none", 403, "That wallet holds none.", 30)) });
  assert.deepEqual(await post({ text: "Hi" }), [403, { error: "none", message: "That wallet holds none.", retryIn: 30 }]);
});

test("a gated model takes no message without a good pass, in a new conversation or an open one", async (t) => {
  const sent: unknown[] = [];
  const { post } = await served(t, { chats: gatedRooms(sent) });
  for (const pass of [undefined, null, "", "made-up", true, ["good"], { pass: "good" }]) {
    assert.deepEqual(await post({ text: "Hi", model: "kept", pass }), [401, SIGN_IN], `new, ${JSON.stringify(pass)}`);
    assert.deepEqual(await post({ text: "Hi", chat: "chat-kept", pass }), [401, SIGN_IN], `open, ${JSON.stringify(pass)}`);
    assert.deepEqual(await post({ text: "Hi", chat: "chat-kept", model: "free", pass }), [401, SIGN_IN], `another model named, ${JSON.stringify(pass)}`);
  }
  assert.deepEqual(sent, []);
  assert.deepEqual(await post({ text: "Hi", model: "kept", pass: "good" }), [200, { chat: "chat-kept", turn: 1, ahead: 0 }]);
  assert.deepEqual(await post({ text: "More", chat: "chat-kept", pass: "good" }), [200, { chat: "chat-kept", turn: 1, ahead: 0 }]);
  assert.deepEqual(sent, [["kept", null, "Hi", "9.9.9.9"], ["kept", "chat-kept", "More", "9.9.9.9"]]);
});

test("a conversation id that isn't text is gone, and never opens a new conversation", async (t) => {
  const sent: unknown[] = [];
  const { post } = await served(t, { chats: gatedRooms(sent) });
  for (const chat of [5, 0, false, "", ["chat-free"], { id: "chat-free" }]) assert.deepEqual(await post({ text: "Hi", chat, model: "free" }), [404, { error: "gone", message: "That conversation has ended." }], JSON.stringify(chat));
  assert.deepEqual(sent, []);
});

test("a free model needs no pass, and the page is told which model is gated", async (t) => {
  const { call, post } = await served(t, { chats: gatedRooms() });
  assert.deepEqual(await post({ text: "Hi", model: "free" }), [200, { chat: "chat-free", turn: 1, ahead: 0 }]);
  assert.deepEqual(ChatState.parse((await call("GET", "/feed/chat"))[1]).models, [{ id: "free", name: "free", line: "A line." }, { id: "kept", name: "kept", line: "A line.", holders: true }]);
});

test("an error nobody expected answers with the standard 500, is logged once without the message, and keeps the server up", async (t) => {
  const { call, post, said } = await served(t, { chats: failing(Object.assign(new Error("boom"), { code: "ECONNREFUSED", status: 502 })) });
  assert.deepEqual(await post({ text: "a reader's words" }), [500, FAILED]);
  assert.equal(said.length, 1);
  const [line = ""] = said;
  assert.match(line, /^POST \/feed\/chat failed: Error: boom/);
  assert.doesNotMatch(line, /a reader's words/);
  assert.equal((await call("GET", "/feed/chat"))[0], 200);
});

test("a stream that can't be opened is answered 500, and isn't left hanging", async (t) => {
  const { call } = await served(t, { chats: { ...answering(), watch: () => { throw new Error("boom"); } } });
  assert.deepEqual((await call("GET", "/feed/chat/events?chat=c")).slice(0, 2), [500, FAILED]);
});

test("a conversation is streamed as it happens, for two calls, past every buffer on the way", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const c = conversation();
  const { stream, costs } = await served(t, { chats: c.chats });
  const heard = await stream("/feed/chat/events?chat=a%2Fb");
  await until(() => heard.text.includes("hello"));
  c.tell({ type: "text", text: "Hi\nthere" });
  await until(() => heard.text.includes("there"));
  assert.equal(heard.text, 'retry: 3000\n\ndata: {"type":"hello","chat":"a/b"}\n\ndata: {"type":"text","text":"Hi\\nthere"}\n\n');
  const { "content-type": type, "cache-control": cache, connection, "x-accel-buffering": buffering, "access-control-allow-origin": origin } = heard.headers;
  assert.deepEqual([heard.status, type, cache, connection, buffering, origin], [200, "text/event-stream", "no-cache, no-transform", "keep-alive", "no", "https://a.page"]);
  assert.deepEqual([c.asked, c.stopped, heard.ended], [["a/b"], 0, false]);
  assert.deepEqual(costs, [["9.9.9.9", 2]]);
  heard.leave();
  await until(() => c.stopped === 1);
});

test("a quiet stream is pinged every 15 seconds", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const c = conversation();
  const { stream, writes } = await served(t, { chats: c.chats });
  const heard = await stream("/feed/chat/events?chat=c");
  await until(() => heard.text.includes("hello"));
  t.mock.timers.tick(14_999);
  assert.equal(writes.includes(": ping\n\n"), false);
  t.mock.timers.tick(1);
  t.mock.timers.tick(15_000);
  await until(() => heard.text.endsWith(": ping\n\n: ping\n\n"));
  heard.leave();
  await until(() => c.stopped === 1);
});

test("the conversation to stream is the first one named, however it is spelled", async (t) => {
  const c = conversation();
  const { stream } = await served(t, { chats: c.chats });
  for (const [asked, id] of [["chat=a&chat=b", "a"], ["x=1&chat=a+b", "a b"], ["chat=%E9", "\ufffd"], ["chat=a?b", "a"], ["chat", ""], ["Chat=a", ""]] as const) {
    const heard = await stream(`/feed/chat/events?${asked}`);
    await until(() => heard.text.includes("hello"));
    heard.leave();
    assert.equal(c.asked.at(-1), id, asked);
  }
  await until(() => c.stopped === c.asked.length);
});

test("a stream ends when the server cuts its connections, and is no longer watched", async (t) => {
  const c = conversation();
  const { server, stream } = await served(t, { chats: c.chats });
  const heard = await stream("/feed/chat/events?chat=c");
  await until(() => heard.text.includes("hello"));
  server.closeAllConnections();
  await until(() => c.stopped === 1);
});

test("a conversation that isn't there is gone, and the stream ends", async (t) => {
  const { stream } = await served(t, { chats: answering() });
  for (const at of ["/feed/chat/events?chat=nope", "/feed/chat/events"]) {
    const heard = await stream(at);
    await until(() => heard.ended);
    assert.deepEqual([heard.status, heard.text], [200, 'retry: 3000\n\ndata: {"type":"gone","message":"That conversation has ended."}\n\n']);
  }
});

test("a conversation that closes says so, then the stream and its pings end", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const c = conversation();
  const { stream, writes } = await served(t, { chats: c.chats });
  const heard = await stream("/feed/chat/events?chat=c");
  await until(() => heard.text.includes("hello"));
  c.tell({ type: "closed", message: "It ended." });
  await until(() => heard.ended && c.stopped === 1);
  t.mock.timers.tick(60_000);
  assert.equal(heard.text, 'retry: 3000\n\ndata: {"type":"hello","chat":"c"}\n\ndata: {"type":"closed","message":"It ended."}\n\n');
  assert.equal(writes.at(-1), 'data: {"type":"closed","message":"It ended."}\n\n');
});

test("a stream says nothing after its last event", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const c = conversation();
  const { stream, writes } = await served(t, { chats: c.chats });
  const heard = await stream("/feed/chat/events?chat=c");
  await until(() => heard.text.includes("hello"));

  c.tell({ type: "closed", message: "It ended." });
  const atTheEnd = writes.length;
  t.mock.timers.tick(15_000);
  c.tell({ type: "text", turn: 1, text: "late" });
  c.tell({ type: "closed", message: "It ended." });

  assert.equal(writes.length, atTheEnd);
  await until(() => heard.ended && c.stopped === 1);
  assert.equal(heard.text.match(/"closed"/g)?.length, 1);
});

test("a reader who leaves is no longer watching, and isn't pinged", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const c = conversation();
  const { stream, writes } = await served(t, { chats: c.chats });
  const heard = await stream("/feed/chat/events?chat=c");
  await until(() => heard.text.includes("hello"));
  heard.leave();
  await until(() => c.stopped === 1);
  const before = writes.length;
  t.mock.timers.tick(60_000);
  assert.equal(writes.length, before);
});

test("only a GET or a POST of /feed/chat and a GET of its events are taken", async (t) => {
  const { call } = await served(t, { chats: answering() });
  for (const [method, at] of [["GET", "/feed/chat/"], ["GET", "/feed/chats"], ["POST", "/feed/chat/events"], ["GET", "/feed/chat/events/"], ["PUT", "/feed/chat"], ["DELETE", "/feed/chat"], ["OPTIONS", "/feed/chat"], ["POST", "/feed/holder"], ["GET", "/feed/models"]] as const) {
    assert.deepEqual((await call(method, at)).slice(0, 2), [404, ""], `${method} ${at}`);
  }
});

test("the routes can't be built without a way to tell the gate's refusal", () => {
  const parts: unknown = { allowed: () => true, chats: null };
  assert.throws(() => chatRoutes(parts as ChatParts), /refusedByGate/);
});
