import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { Forwarders, Purse, straightTo } from "../../../../packages/private-question/ask/index.ts";
import { found } from "../../../../tests/shared/found.ts";
import type { PrivateDesk } from "../open.ts";
import { aForwarder } from "./a-forwarder.ts";
import { aDesk, askersKey } from "./a-room.ts";
import { aSite } from "./a-site.ts";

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

test("what the site answers comes back through the forwarder, refusals too, and the forwarder reads none of it", async (t) => {
  const { forwarders, forwarder, logged, spent } = await forwarded(t);
  await assert.rejects(forwarders.forOneQuestion()(read), { code: "box" });
  const [first] = forwarder.passed;
  const { sent, answered, kind } = found(first);

  assert.deepEqual([forwarder.passed.length, sent.length, answered.length, kind], [1, 2_167, 1_072, "message/ohttp-res"]);
  assert.deepEqual(spent, ["127.0.0.1"]);
  assert.equal(sent.includes(read.body.key) || answered.includes("box"), false);
  assert.deepEqual(logged, []);
});

test("only asking, reading and stopping can be forwarded, because tokens are counted by address", async (t) => {
  const { forwarders, url } = await forwarded(t);
  const way = forwarders.forOneQuestion();

  for (const name of ["till", "tokens", "way-in", "machine/join", "forwarded", "../profile"]) await assert.rejects(way({ name, body: {}, signal }), { message: "The server answered 404." }, name);
  assert.equal(typeof (await straightTo(url)({ name: "till", body: {}, signal })), "object");
});

test("the token goes along with the question", async (t) => {
  const { forwarders, url } = await forwarded(t);
  const token = Buffer.from(await new Purse(straightTo(url)).take(signal)).toString("base64url");
  const ask = (paid: string) => forwarders.forOneQuestion()({ name: "ask", body: {}, signal, token: paid });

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
