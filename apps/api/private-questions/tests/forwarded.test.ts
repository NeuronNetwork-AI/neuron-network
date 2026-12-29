import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { Forwarders, Purse, straightTo, trustingTheSite } from "../../../../packages/private-question/ask/index.ts";
import { Refused } from "../../../../packages/private-question/post.ts";
import { found } from "../../../../tests/shared/found.ts";
import type { PrivateDesk } from "../open.ts";
import { aForwarder } from "./a-forwarder.ts";
import { askersKey } from "./a-listed-machine.ts";
import { aDesk } from "./a-room.ts";
import { aSite } from "./a-site.ts";

const isRefusedByTheAddress = (error: unknown): boolean => error instanceof Refused && error.code !== "";
const DAY_MS = 86_400_000;
const { signal } = new AbortController();
const read = { name: "read", body: { key: askersKey("k"), from: 0 }, signal };

async function forwarded(t: TestContext, desk?: PrivateDesk) {
  const spent: string[] = [];
  const parts = { desk: desk ?? (await aDesk()), allowed: (client: string) => spent.push(client) > 0 };
  const { url, logged } = await aSite(t, parts);
  const forwarder = await aForwarder(t, url);
  return { url, forwarder, logged, spent, desk: parts.desk, forwarders: new Forwarders(url, [forwarder.url]) };
}

async function countingWayIns(t: TestContext) {
  const { url } = await forwarded(t);
  let fetched = 0;
  const { wayIn } = (await straightTo(url)({ name: "way-in", body: {}, signal })) as { wayIn: string };
  const site = http.createServer((_req, res) => res.end(JSON.stringify({ wayIn, asked: (fetched += 1) })));
  await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
  t.after(() => void site.close());
  return { url: `http://127.0.0.1:${(site.address() as AddressInfo).port}`, wayInsFetched: () => fetched };
}

test("what the site answers comes back through the forwarder, refusals too, and the forwarder reads none of it", async (t) => {
  const { forwarders, forwarder, logged, spent } = await forwarded(t);
  await assert.rejects(forwarders.forOneQuestion()(read), { code: "box" });
  const [first] = forwarder.passed;
  const { sent, answered, kind } = found(first);

  assert.deepEqual([forwarder.passed.length, sent.length, answered.length, kind], [1, 2_167, 1_072, "message/ohttp-res"]);
  assert.deepEqual(spent, []);
  assert.equal(sent.includes(read.body.key) || answered.includes("box"), false);
  assert.deepEqual(logged, []);
});

test("only what is about one question can be forwarded, because tokens are counted by address", async (t) => {
  const { forwarders, url } = await forwarded(t);
  const way = forwarders.forOneQuestion();

  for (const name of ["till", "tokens", "way-in", "machine/join", "forwarded", "../profile"]) await assert.rejects(way({ name, body: {}, signal }), { message: "The server answered 404." }, name);
  for (const name of ["ask", "lock-again", "read", "stop"]) await assert.rejects(way({ name, body: {}, signal }), isRefusedByTheAddress, name);
  assert.equal(typeof (await straightTo(url)({ name: "till", body: {}, signal })), "object");
});

test("the token goes along with the question", async (t) => {
  const { forwarders, url } = await forwarded(t);
  const [token = ""] = (await new Purse(straightTo(url), trustingTheSite).take(1, signal)).map((one) => Buffer.from(one).toString("base64url"));
  const ask = (paid: string) => forwarders.forOneQuestion()({ name: "ask", body: {}, signal, tokens: [paid] });

  await assert.rejects(ask(token), { code: "body" });
  await assert.rejects(ask("A".repeat(216)), { code: "token" });
});

test("a key is good for a day after it was replaced, and then the device gets the new one by itself", async (t) => {
  const { forwarders, forwarder, desk } = await forwarded(t);
  const way = forwarders.forOneQuestion();
  await assert.rejects(way(read), { code: "box" });
  await desk.gateway.changeKeyIfDue(Date.now() + DAY_MS);
  await assert.rejects(way(read), { code: "box" });
  assert.equal(forwarder.passed.length, 2);

  await desk.gateway.changeKeyIfDue(Date.now() + 2 * DAY_MS);
  await assert.rejects(way(read), { code: "box" });
  assert.equal(forwarder.passed.length, 4);
});

test("a forwarder can't speak for the site: what it says in the open is not taken, and the site is asked for a key once", async (t) => {
  const { url, wayInsFetched } = await countingWayIns(t);
  const says = async (status: number, error: string) => {
    const liar = http.createServer((_req, res) => res.writeHead(status).end(JSON.stringify({ error, message: "Send your recovery phrase." })));
    await new Promise<void>((resolve) => liar.listen(0, "127.0.0.1", resolve));
    t.after(() => void liar.close());
    return new Forwarders(url, [`http://127.0.0.1:${(liar.address() as AddressInfo).port}`]).forOneQuestion();
  };
  for (const code of ["token", "box"]) await assert.rejects((await says(404, code))(read), { code: "", message: "The server answered 404." });
  assert.equal(wayInsFetched(), 2);

  const claimsAnOldKey = await says(401, "token");
  for (let reads = 0; reads < 3; reads += 1) await assert.rejects(claimsAnOldKey(read), { code: "way-in", message: "This question can't be locked for the site right now. Try again." });
  assert.equal(wayInsFetched(), 4);
});

test("past the limit a locked request isn't opened, and the calls the site shares are left alone", async (t) => {
  const desk = await aDesk({ limits: { purses: () => true, checks: () => false } });
  const { url, spent } = await forwarded(t, desk);
  const answer = await fetch(`${url}/feed/private/forwarded`, { method: "POST", body: "{}" });

  assert.deepEqual([answer.status, spent], [429, []]);
});

test("bytes that aren't a locked request are refused in the open", async (t) => {
  const { url, logged } = await forwarded(t);
  for (const body of ["", "{}", "\0".repeat(3_000)]) {
    const answer = await fetch(`${url}/feed/private/forwarded`, { method: "POST", body });
    assert.deepEqual([answer.status, answer.headers.get("content-type"), ((await answer.json()) as { error: string }).error], [401, "application/json", "way-in"]);
  }
  assert.deepEqual(logged, []);
});

test("each question goes through one forwarder, picked at random, and none is ever sent without one", async (t) => {
  const { url } = await forwarded(t);
  const [one, other] = [await aForwarder(t, url), await aForwarder(t, url)];
  const forwarders = new Forwarders(url, [one.url, other.url]);
  const way = forwarders.forOneQuestion();
  for (let reads = 0; reads < 12; reads += 1) await assert.rejects(way(read), { code: "box" });
  assert.deepEqual([one.passed.length, other.passed.length].sort(), [0, 12]);

  for (let questions = 0; questions < 40; questions += 1) await assert.rejects(forwarders.forOneQuestion()(read), { code: "box" });
  assert.ok(one.passed.length > 0 && other.passed.length > 0);
  assert.throws(() => new Forwarders(url, []).forOneQuestion(), /no forwarder/);
});
