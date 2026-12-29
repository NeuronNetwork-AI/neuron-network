import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { fromBase64, toBase64 } from "../../../../packages/private-question/relay/index.ts";
import { blindTokens, finishTokens } from "../../../../packages/private-question/tokens/index.ts";
import type { PrivateDesk } from "../open.ts";
import { aLockedQuestion, askersKey, joinFor, LISTED, NONCE, PIECE, START_MS } from "./a-listed-machine.ts";
import { aDesk } from "./a-room.ts";
import { aSite } from "./a-site.ts";

const KEY = askersKey("k");
const EXCHANGE = "A".repeat(1496);
const WRAPPED = "A".repeat(64);
const { openings, ...rest } = aLockedQuestion();
const LOCKED = { ...rest, openings: openings.map(({ machine }) => ({ machine, exchange: EXCHANGE, wrappedKey: WRAPPED })) };
const LONG_BODY = "A".repeat(40_000);
const PATHS = ["way-in", "forwarded", "till", "tokens", "ask", "lock-again", "read", "stop", "machine/join", "machine/turn"];

const TOKEN_WAITS_MS = 10_000;
type Given = { desk?: PrivateDesk | null; allowed?: (client: string, calls: number) => boolean };

async function served(t: TestContext, { desk, allowed }: Given = {}) {
  const costs: number[] = [];
  const spend = allowed ?? ((_client: string, calls: number) => costs.push(calls) > 0);
  const { url, logged } = await aSite(t, { allowed: spend, desk: desk === undefined ? await aDesk() : desk });
  const post = async (path: string, body: unknown, ...tokens: string[]) => {
    const answer = await fetch(`${url}/feed/private/${path}`, { method: "POST", headers: tokens.length === 0 ? {} : { authorization: tokens.map((token) => `PrivateToken token="${token}"`).join(", ") }, body: typeof body === "string" ? body : JSON.stringify(body) });
    return { status: answer.status, body: (await answer.json()) as Record<string, any> };
  };
  const buy = async () => {
    const key = fromBase64((await post("till", {})).body["key"]);
    const { request, kept } = await blindTokens(key);
    const { response } = (await post("tokens", { request: toBase64(request) })).body;
    return finishTokens(key, kept, fromBase64(response)).map((token) => Buffer.from(token).toString("base64url"));
  };
  return { post, buy, costs, logged };
}

type Post = Awaited<ReturnType<typeof served>>["post"];

async function joinAndPassTest(post: Post, machine: string) {
  const { pass } = (await post("machine/join", joinBody(machine))).body;
  const { question } = (await post("machine/turn", { pass, turn: 1, tells: [] })).body["orders"][0];
  await post("machine/turn", { pass, turn: 2, tells: [{ tell: "started", question, nonce: NONCE }, { tell: "piece", question, piece: PIECE }, { tell: "written", question }] });
  return { pass, next: post("machine/turn", { pass, turn: 3, tells: [{ tell: "signed", question, attempt: 0, statement: { question: NONCE, answer: NONCE, rest: NONCE }, signature: `${"A".repeat(86)}==` }] }) };
}

const joinBody = (machine: string) => ({ ...joinFor(machine), signature: Buffer.from(joinFor(machine).signature).toString("base64") });

test("every address is closed where no machines are listed", async (t) => {
  const { post, costs } = await served(t, { desk: null });
  const answers = await Promise.all(PATHS.map((path) => post(path, "{}")));

  assert.deepEqual(answers, PATHS.map(() => ({ status: 404, body: { error: "closed", message: "Private questions aren't open here." } })));
  assert.deepEqual(costs, []);
});

test("a question goes to a machine as it was locked, and its asker reads what the machine sends", async (t) => {
  const { post, buy, costs, logged } = await served(t);
  const [token = ""] = await buy();
  const machines = await Promise.all(LISTED.slice(0, 2).map((machine) => joinAndPassTest(post, machine)));
  const asked = await post("ask", { key: KEY, locked: LOCKED }, token);
  const [turn] = await Promise.all(machines.map(({ next }) => next));
  const question: string = turn?.body["orders"][0].question;
  await post("machine/turn", { pass: machines[0]?.pass, turn: 4, tells: [{ tell: "started", question, nonce: NONCE }, { tell: "piece", question, piece: PIECE }] });
  const read = await post("read", { key: KEY, from: 1 });

  assert.deepEqual(asked, { status: 200, body: { kept: true } });
  assert.deepEqual(turn?.body["orders"].map((order: { locked: string }) => ({ ...order, locked: JSON.parse(order.locked) })), [{ do: "answer", question, locked: LOCKED }]);
  assert.notEqual(question, LOCKED.fingerprint);
  assert.deepEqual(read, { status: 200, body: { told: [{ tell: "piece", machine: LISTED[0], piece: PIECE }], next: 2, ended: false, ahead: null } });
  assert.deepEqual(await post("stop", { key: KEY }), { status: 200, body: { stopped: true } });
  assert.deepEqual([costs, logged], [[5, 5], []]);
});

test("a wrong key or pass is refused, and uses up no calls of somebody else behind the same address", async (t) => {
  const { post, costs } = await served(t);
  const answers = [await post("read", { key: KEY, from: 0 }), await post("stop", { key: KEY }), await post("machine/turn", { pass: KEY, turn: 1, tells: [] })];

  assert.deepEqual(answers.map(({ status, body }) => [status, body["error"]]), [[404, "box"], [404, "box"], [401, "pass"]]);
  assert.deepEqual(costs, []);
});

test("whoever is over the limit is refused before what they sent is read", async (t) => {
  const no = () => false;
  const { post } = await served(t, { allowed: no, desk: await aDesk({ limits: { purses: no, checks: no } }) });
  const answers = [await post("tokens", "not json"), await post("machine/join", "not json"), await post("ask", "not json", "A".repeat(216))];

  assert.deepEqual(answers.map(({ status }) => status), [429, 429, 429]);
});

test("a body of the wrong shape or size is refused in plain words", async (t) => {
  const { post, buy, logged } = await served(t);
  const [token = ""] = await buy();
  const wrong = [
    ["ask", "not json"],
    ["ask", { key: KEY, locked: { ...LOCKED, words: "What is this rash?" } }],
    ["ask", { key: "short", locked: LOCKED }],
    ["ask", { key: KEY, locked: { ...LOCKED, openings: Array(21).fill(LOCKED.openings[0]) } }],
    ["read", { key: KEY, from: -1 }],
    ["tokens", { request: "A".repeat(220) }],
    ["machine/turn", { pass: KEY, turn: 1, tells: [{ tell: "piece", question: LOCKED.fingerprint, piece: "AAAA" }] }],
  ] as const;
  const statuses = [];
  for (const [path, body] of wrong) statuses.push((await post(path, body, token)).status);
  const tooLong = await post("machine/turn", { pass: KEY, turn: 1, tells: [], more: "A".repeat(65_536) });

  assert.deepEqual(statuses, wrong.map(() => 400));
  assert.deepEqual([tooLong.status, tooLong.body["error"]], [413, "size"]);
  assert.deepEqual(logged, []);
});

test("a machine that isn't let in is told why", async (t) => {
  const { post } = await served(t);
  const [machine = ""] = LISTED;
  const stranger = await post("machine/join", { ...joinBody(machine), machine: "ab".repeat(32) });
  const skipped = await post("machine/join", joinBody(machine));
  const turn = await post("machine/turn", { pass: skipped.body["pass"], turn: 5, tells: [] });

  assert.deepEqual([stranger.status, stranger.body["error"]], [403, "not-listed"]);
  assert.deepEqual([turn.status, turn.body["error"]], [409, "turn"]);
});

test("a token pays for one question, and asking again after a lost answer costs nothing more", async (t) => {
  const { post, buy } = await served(t);
  const [token = "", another = ""] = await buy();
  const first = { key: KEY, locked: LOCKED };
  const second = { key: askersKey("z"), locked: { ...LOCKED, fingerprint: aLockedQuestion("z").fingerprint } };
  const answers = [await post("ask", first, token), await post("ask", first, token), await post("ask", second, token), await post("ask", second, another)];

  assert.deepEqual(answers.map(({ status, body }) => [status, body["error"]]), [[200, undefined], [200, undefined], [401, "token"], [200, undefined]]);
  await post("stop", { key: KEY });
  assert.equal((await post("ask", first, token)).status, 401);
});

test("locking a waiting question again needs its key and no token, and counts as one check", async (t) => {
  const checked: number[] = [];
  const { post, buy } = await served(t, { desk: await aDesk({ limits: { purses: () => true, checks: (_client, calls) => checked.push(calls) < 4 } }) });
  const [token = ""] = await buy();
  const again = { ...LOCKED, fingerprint: aLockedQuestion("z").fingerprint };
  await post("ask", { key: KEY, locked: LOCKED }, token);
  const answers = [await post("lock-again", { key: KEY, locked: again }), await post("lock-again", { key: askersKey("x"), locked: again }), await post("lock-again", "not json")];

  assert.deepEqual(answers.map(({ status, body }) => [status, body["error"]]), [[200, undefined], [404, "box"], [429, "rate"]]);
  assert.deepEqual(checked, [1, 1, 1, 1]);
});

test("a question that isn't paid with the tokens its size costs is refused, and keeps them", async (t) => {
  const { post, buy } = await served(t);
  const [one = "", two = "", three = ""] = await buy();
  const long = { key: KEY, locked: { ...LOCKED, body: LONG_BODY } };
  const wrong = [await post("ask", long, one), await post("ask", long, one, two, three), await post("ask", { key: KEY, locked: LOCKED }, one, two), await post("ask", long, one, one)];

  assert.deepEqual(wrong.map(({ status, body }) => [status, body["error"]]), [[402, "price"], [402, "price"], [402, "price"], [401, "token"]]);
  assert.deepEqual((await post("ask", long, one, two)).body, { kept: true });
  assert.equal((await post("ask", { key: askersKey("z"), locked: LOCKED }, two)).status, 401);
});

test("one spent token among good ones is refused, and the good ones aren't spent", async (t) => {
  const { post, buy } = await served(t);
  const [spent = "", good = ""] = await buy();
  await post("ask", { key: KEY, locked: LOCKED }, spent);
  const mixed = await post("ask", { key: askersKey("z"), locked: { ...LOCKED, body: LONG_BODY } }, good, spent);
  const after = await post("ask", { key: askersKey("y"), locked: LOCKED }, good);

  assert.deepEqual([mixed.status, mixed.body["error"], after.status], [401, "token", 200]);
});

test("a made-up token behind a genuine one is refused, and the genuine one isn't spent", async (t) => {
  const { post, buy } = await served(t);
  const [good = ""] = await buy();
  const mixed = await post("ask", { key: KEY, locked: { ...LOCKED, body: LONG_BODY } }, good, `${good.slice(0, -1)}${good.endsWith("A") ? "B" : "A"}`);

  assert.deepEqual([mixed.status, mixed.body["error"]], [401, "token"]);
  assert.equal((await post("ask", { key: KEY, locked: LOCKED }, good)).status, 200);
});

test("a waiting question can't be made longer than what was paid for", async (t) => {
  const { post, buy } = await served(t);
  const [token = ""] = await buy();
  await post("ask", { key: KEY, locked: LOCKED }, token);
  const longer = await post("lock-again", { key: KEY, locked: { ...LOCKED, fingerprint: aLockedQuestion("z").fingerprint, body: LONG_BODY } });

  assert.deepEqual([longer.status, longer.body["error"]], [402, "price"]);
  assert.equal((await post("ask", { key: KEY, locked: LOCKED }, token)).status, 200);
});

test("each token counts as one check, and more than any question costs aren't looked at", async (t) => {
  const checked: number[] = [];
  const { post, buy } = await served(t, { desk: await aDesk({ limits: { purses: () => true, checks: (_client, calls) => checked.push(calls) > 0 } }) });
  const tokens = [...(await buy()), ...(await buy())];
  const long = { key: KEY, locked: { ...LOCKED, body: LONG_BODY } };
  const answers = [await post("ask", long, ...tokens.slice(0, 2)), await post("ask", long, ...tokens.slice(2, 8))];

  assert.deepEqual([answers.map(({ status }) => status), checked], [[200, 401], [2]]);
});

test("getting tokens uses up none of the site's calls, and one address gets them twice in ten seconds", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: START_MS });
  const { post, buy, costs } = await served(t);
  await buy();
  await buy();
  const third = await post("tokens", { request: "" });
  t.mock.timers.tick(TOKEN_WAITS_MS);

  assert.deepEqual([third.status, third.body["error"], costs], [429, "rate", []]);
  assert.equal((await buy()).length, 5);
});

test("a question without a genuine token is refused before it is read", async (t) => {
  const { post, buy } = await served(t);
  const [foreign = ""] = await (await served(t)).buy();
  const answers = [await post("ask", "not json"), await post("ask", "not json", "A".repeat(216)), await post("ask", "not json", foreign)];

  assert.deepEqual(answers.map(({ status, body }) => [status, body["error"]]), Array(3).fill([401, "token"]));
  assert.equal((await buy()).length, 5);
});

test("a token isn't spent on a question the site had no room for", async (t) => {
  const size = JSON.stringify(LOCKED).length;
  for (const mostBytes of [0, size - 1]) {
    const desk = await aDesk({ mostBytes });
    const { post, buy } = await served(t, { desk });
    const [token = ""] = await buy();

    assert.equal((await post("ask", { key: KEY, locked: LOCKED }, token)).body["error"], "full");
    assert.equal(desk.till.isSpent(fromBase64(Buffer.from(token, "base64url").toString("base64"))), false);
  }
});
