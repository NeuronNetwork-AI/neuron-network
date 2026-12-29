import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { Keypair } from "@solana/web3.js";
import { allowance } from "../../http/index.ts";
import { HolderError, Holders } from "../../wallet-gate/index.ts";
import { EVERY_PART_CLOSED, serving } from "./fixtures/serving.ts";
import type { Given } from "./fixtures/serving.ts";
import { serveWeb } from "../index.ts";
import type { WebParts } from "../index.ts";

const LIMIT = { timeout: 20_000 };
const WALLET = "7fZRpXZvfPGBLoQnAKuMjsrWRY2qVRKk71QkeC4XJ4ot";
const MODEL = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";
const OUR_PAGE = "http://localhost:4173";
const ANY_METHOD = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
const ASKED_FIRST = ["/rpc", "/feed/ask", "/feed/picks", "/feed/profile", "/feed/chat", "/feed/holder", "/feed/operators/link", "/feed/operators/mine", "/feed/operators/sign-in", "/feed/operators/sign-out"];

const from = (name: string) => async (): Promise<object> => ({ from: name });
const OPEN: Given = {
  explorer: { explorer: { answer: async (calls: unknown[]) => calls.map((id) => ({ jsonrpc: "2.0", id, result: 1 })), cost: () => 1 } },
  models: { list: from("models") },
  picks: { picks: { deal: () => ({ from: "picks" }) } },
  operators: { reports: { file: "", take: from("reports"), list: () => [], pending: () => [] }, lending: { prepareLink: () => ({ from: "lending" }) } },
  story: { asks: { prepare: () => ({ from: "asks" }) } },
  profile: { profiles: { get: () => ({ from: "profiles" }) } },
  walletGate: { holders: { prepare: () => "access" } },
  chat: {
    chats: {
      info: () => ({ from: "chats" }),
      send: async ({ text }: { text: string }) => {
        if (text === "gated") throw new HolderError("pass", 401, "Sign in first.");
        if (text === "broken") throw new Error("a detail nobody outside should read");
        return { from: "chats" };
      },
    },
  },
};

type Call = (url: string, viewer: string) => Promise<Response>;
const get = (at: string): Call => (url, viewer) => fetch(url + at, { headers: { "x-real-ip": viewer } });
const post = (at: string, body: object = {}): Call => (url, viewer) => fetch(url + at, { method: "POST", headers: { "x-real-ip": viewer }, body: JSON.stringify(body) });

const REACHED: [name: string, call: Call][] = [
  ["asks", post("/feed/ask")],
  ["picks", post("/feed/picks")],
  ["profiles", get(`/feed/profile?wallet=${WALLET}`)],
  ["chats", post("/feed/chat", { text: "hello" })],
  ["reports", post("/feed/operators")],
  ["models", get("/feed/models")],
  ["lending", post("/feed/operators/link")],
];

test("every feature answers at its own address", LIMIT, async (t) => {
  const url = await serving(t, OPEN);

  for (const [name, call] of REACHED) {
    const answer = await call(url, name);
    assert.deepEqual([name, answer.status, (await answer.json() as { from: string }).from], [name, 200, name]);
  }
});

const HANDED_ON = [
  { at: "/feed/models", error: "closed" },
  { method: "POST", at: "/feed/holder", error: "closed" },
  { at: "/feed/operators/list", error: "closed" },
  { method: "POST", at: "/feed/operators/link", error: "lend" },
  { at: "/sync/genesis.json", error: "closed" },
  { at: "/sync/upload/short", error: "closed" },
  { at: `/sync/upload/%34${MODEL.slice(1)}`, error: "closed" },
  { at: `/sync/upload/${MODEL}`, error: "lane" },
  { method: "POST", at: `/sync/upload/${MODEL}?at=0`, error: "lane" },
  { at: "/feed/ask", error: "none" },
  { method: "POST", at: "/feed/ask", error: "closed" },
  { at: "/feed/story", error: "none" },
  { at: "/feed/pages", error: "none" },
  { at: "/feed/picks", error: "none" },
  { at: "/feed/profiles", error: "none" },
  { at: "/feed/profile", error: "closed" },
  { at: "/feed/chat", error: "closed" },
  { at: "/feed/chat/events", error: "closed" },
];
test("a feature that is closed says so at its own address, and an address of nobody's answers with nothing", LIMIT, async (t) => {
  const url = await serving(t);

  for (const { method = "GET", at, error } of HANDED_ON) {
    const answer = await fetch(url + at, { method });
    assert.deepEqual([at, answer.status, (await answer.json() as { error: string }).error], [at, 404, error]);
  }
  const nobodys = await fetch(`${url}/nothing-here`);
  assert.deepEqual([nobodys.status, await nobodys.text()], [404, ""]);
});

test("a call of each feature counts against one allowance", LIMIT, async (t) => {
  const url = await serving(t, OPEN);
  const limited: [name: string, call: Call][] = [["the wallet gate", post("/feed/holder")], ["the chain's window", post("/rpc", { jsonrpc: "2.0", id: 1, method: "getSlot" })], ...REACHED.filter(([name]) => name !== "asks")];

  for (const [name, call] of limited) {
    const spent = await Promise.all(Array.from({ length: 60 }, () => post("/feed/picks")(url, `spent ${name}`)));
    assert.equal(spent.every(({ status }) => status === 200), true, name);

    assert.equal((await call(url, `spent ${name}`)).status, 429, name);
    assert.notEqual((await call(url, `fresh ${name}`)).status, 429, name);
  }
});

test("the wallet gate's refusal of a message is told to the reader, and a fault is told only to the log", LIMIT, async (t) => {
  const logged: string[] = [];
  const url = await serving(t, OPEN, { log: (line) => logged.push(line) });

  const refused = await post("/feed/chat", { text: "gated" })(url, "reader");
  const broken = await post("/feed/chat", { text: "broken" })(url, "reader");

  assert.deepEqual([refused.status, await refused.json()], [401, { error: "pass", message: "Sign in first." }]);
  assert.deepEqual([broken.status, await broken.json()], [500, { error: "server", message: "Something went wrong here. Try again in a moment." }]);
  assert.match(logged.join("\n"), /a detail nobody outside should read/);
});

test("the server's health is asked for each time, at both addresses, and never kept", LIMIT, async (t) => {
  let asked = 0;
  const url = await serving(t, {}, { health: () => ({ status: "ok", asked: ++asked }) });

  for (const [at, count] of [["/health", 1], ["/feed/health", 2], ["/health?now", 3]] as const) {
    const answer = await fetch(url + at);
    assert.deepEqual([answer.status, answer.headers.get("content-type"), answer.headers.get("cache-control"), await answer.json()], [200, "application/json", "no-cache", { status: "ok", asked: count }]);
  }
});

test("a health that fails is answered as a fault, and the server goes on", LIMIT, async (t) => {
  const url = await serving(t, {}, { health: () => { throw new Error("no story yet"); } });

  assert.equal((await fetch(`${url}/health`)).status, 500);
  assert.equal((await fetch(`${url}/nothing-here`)).status, 404);
});

test("a page of the site may read every answer, and another site's page may not", LIMIT, async (t) => {
  const url = await serving(t, OPEN, { origins: ["https://our.site"] });

  for (const [origin, isOurs] of [[OUR_PAGE, true], ["http://127.0.0.1:4173", true], ["https://our.site", true], ["https://other.page", false], ["https://our.site.other.page", false]] as const) {
    const answer = await fetch(`${url}/feed/models`, { headers: { origin } });
    assert.equal(answer.headers.get("access-control-allow-origin"), isOurs ? origin : null, origin);
  }
});

test("a page that asks first whether it may post is told so, open or closed, at the exact addresses", LIMIT, async (t) => {
  for (const url of [await serving(t, OPEN), await serving(t)]) {
    for (const at of ASKED_FIRST) {
      const answer = await fetch(`${url}${at}?x=1`, { method: "OPTIONS", headers: { origin: OUR_PAGE } });
      const headers = ["access-control-allow-origin", "access-control-allow-methods", "access-control-allow-headers", "access-control-max-age"].map((name) => answer.headers.get(name));
      assert.deepEqual([at, answer.status, await answer.text(), ...headers], [at, 204, "", OUR_PAGE, "POST", "Content-Type", "600"]);
    }
    for (const at of ["/feed/holder/", "/feed/story", "/feed/operators"]) assert.notEqual((await fetch(url + at, { method: "OPTIONS" })).status, 204, at);
  }
});

const gate = (): Holders => new Holders({ site: "https://neuronnetwork.dev", chain: () => CHAIN, balance: async () => 5n });
test("a page may read a sign-in's answer and its refusal, and another site's page may not", LIMIT, async (t) => {
  const url = await serving(t, { walletGate: { holders: gate() } });
  const asked = JSON.stringify({ wallet: Keypair.generate().publicKey.toBase58() });

  for (const [body, status] of [[asked, 200], ["{", 400]] as const) {
    const [ours, other] = await Promise.all([OUR_PAGE, "https://other.page"].map((origin) => fetch(`${url}/feed/holder`, { method: "POST", body, headers: { origin } })));
    assert.deepEqual([ours, other].map((r) => [r?.status, r?.headers.get("access-control-allow-origin")]), [[status, OUR_PAGE], [status, null]]);
  }
});

test("a sign-in is taken only at its exact address, and only by POST", LIMIT, async (t) => {
  const url = await serving(t, { walletGate: { holders: gate() } });

  for (const [method, at] of [["GET", "/feed/holder"], ["PUT", "/feed/holder"], ["DELETE", "/feed/holder"], ["POST", "/feed/holder/"], ["POST", "/feed/hold%65r"], ["OPTIONS", "/feed/holder/"]] as const) {
    const answer = await fetch(url + at, { method });
    assert.deepEqual([method, at, answer.status, await answer.text()], [method, at, 404, ""]);
  }
});

test("the chain's window takes calls only by POST, and says what runs here to any method", LIMIT, async (t) => {
  const url = await serving(t);

  const batch = await fetch(`${url}/rpc`, { method: "POST", body: "[]" });
  assert.deepEqual([batch.status, (await batch.json() as { error: { code: number } }).error.code], [400, -32600]);
  assert.equal((await fetch(`${url}/rpc`)).status, 404);
  for (const method of ANY_METHOD) {
    const info = await fetch(`${url}/rpc/info`, { method });
    assert.deepEqual([method, info.status, await info.json()], [method, 200, {}]);
  }
});

test("the live feed opens for any method", LIMIT, async (t) => {
  const opened: string[] = [];
  const follow = (req: http.IncomingMessage, res: http.ServerResponse): void => {
    opened.push(req.method ?? "");
    res.end("data: {}\n\n");
  };
  const url = await serving(t, { story: { feed: { follow, keepOpen: () => {} } } });

  for (const method of ANY_METHOD) await fetch(`${url}/feed`, { method });

  assert.deepEqual(opened, ANY_METHOD);
});

test("a port that is taken is an error of the server", LIMIT, async (t) => {
  const taken = http.createServer().listen(0, "127.0.0.1");
  await once(taken, "listening");
  t.after(() => taken.close());

  const server = serveWeb({ host: "127.0.0.1", port: (taken.address() as AddressInfo).port, origins: [], health: () => ({}), parts: { allowed: allowance(), ...EVERY_PART_CLOSED } as unknown as WebParts, log: () => {} });

  const [error] = await once(server, "error");
  assert.equal(error.code, "EADDRINUSE");
});
