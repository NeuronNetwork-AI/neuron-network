import test from "node:test";
import assert from "node:assert/strict";
import { startDriver, skipWithout, CHAT_DRIVER_NEEDS } from "./driver-start.ts";
import type { RunningDriver } from "./driver-start.ts";

const skip = skipWithout(...CHAT_DRIVER_NEEDS);
type Health = { status: string; run: string; turn: number; chain: number; clients: number; reads: object };

const WALLET = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
let driver: RunningDriver;
test.before(async () => {
  if (!skip) driver = await startDriver();
}, { timeout: 90_000 });
test.after(() => driver && driver.stop());

async function said(route: string, init?: RequestInit) {
  const r = await fetch(driver.url + route, { redirect: "manual", ...init });
  const text = await r.text();
  return [r.status, text ? JSON.parse(text).error : null];
}
const posting = (body = "{}") => ({ method: "POST", headers: { "content-type": "application/json" }, body });
const health = async () => (await (await fetch(`${driver.url}/feed/health`)).json()) as Health;

async function clientsOnceTheyAre(wanted: number): Promise<number> {
  let clients = (await health()).clients;
  for (let tries = 0; clients !== wanted && tries < 100; tries++) {
    await new Promise((r) => setTimeout(r, 20));
    clients = (await health()).clients;
  }
  return clients;
}

const OFF: [what: string, route: string, init: RequestInit | undefined, reason: string][] = [
  ["a reader's question", "/feed/ask", posting(), "closed"],
  ["a reader's picks", "/feed/picks", posting(), "closed"],
  ["a reader's profile", "/feed/profile", posting(), "closed"],
  ["a wallet's profile", `/feed/profile?wallet=${WALLET}`, undefined, "closed"],
  ["a message to a reader's terminal", "/feed/chat", posting(), "closed"],
  ["the state of readers' terminals", "/feed/chat", undefined, "closed"],
  ["a reader's conversation stream", "/feed/chat/events?chat=x", undefined, "closed"],
  ["a holder's sign-in", "/feed/holder", posting(), "closed"],
  ["the list of readers' models", "/feed/models", undefined, "closed"],
  ["an operator's report", "/feed/operators", posting(), "closed"],
  ["the list of operators", "/feed/operators/list", undefined, "closed"],
  ["the chain's files for operators", "/sync/genesis.json", undefined, "closed"],
  ["a machine's status on a chain without the model lane", `/feed/operators/status?key=${WALLET}`, undefined, "lane"],
  ["a machine asking for work on a chain without the model lane", "/sync/work/take", posting(), "lane"],
  ["the log of questions", "/feed/ask", undefined, "none"],
  ["the record of the story with nowhere to keep it", "/feed/story", undefined, "none"],
  ["the log of picks", "/feed/picks", undefined, "none"],
  ["the log of profiles", "/feed/profiles", undefined, "none"],
  ["the log of operators' reports", "/feed/operators", undefined, "none"],
  ["the log of pages posted to Solana", "/feed/pages", undefined, "none"],
];
for (const [what, route, init, reason] of OFF) {
  test(`with its feature off, ${what} is answered 404`, { skip }, async () => {
    assert.deepEqual(await said(route, init), [404, reason]);
  });
}

test("with characters off, a shared visit sends the person to the story", { skip }, async () => {
  const r = await fetch(`${driver.url}/feed/share/${WALLET}/3`, { redirect: "manual" });

  assert.equal(r.status, 302);
  assert.equal(r.headers.get("location"), "https://neuronnetwork.dev/story/");
});

test("with characters off, a visit has no picture", { skip }, async () => {
  const r = await fetch(`${driver.url}/feed/card/${WALLET}/3.png`);

  assert.equal(r.status, 404);
});

test("a path the driver doesn't serve is answered 404", { skip }, async () => {
  const r = await fetch(`${driver.url}/feed/nothing`);

  assert.equal(r.status, 404);
});

test("health reports the run, the turn, the chain and the explorer's cache", { skip }, async () => {
  const body = await health();

  assert.equal(body.status, "ok");
  assert.match(body.run, /^[0-9a-z]+$/);
  assert.ok(Number.isInteger(body.turn));
  assert.equal(body.chain, 1);
  assert.deepEqual(Object.keys(body.reads).sort(), ["hits", "kept", "megabytes", "misses", "ready"]);
});

test("health counts the viewers connected to the feed", { skip }, async () => {
  const before = (await health()).clients;
  const leave = new AbortController();

  const stream = await fetch(`${driver.url}/feed`, { signal: leave.signal });
  const during = (await health()).clients;
  leave.abort();

  assert.equal(stream.headers.get("content-type"), "text/event-stream");
  assert.equal(during, before + 1);
  assert.equal(await clientsOnceTheyAre(before), before);
});
