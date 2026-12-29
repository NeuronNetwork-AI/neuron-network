import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { found } from "../../../tests/shared/found.ts";
import { MachineLink } from "../machine-link/link.ts";
import type { News, Work } from "../machine-link/program.ts";
import { Refused } from "../post.ts";
import type { Orders, Turn } from "../machine-link/server.ts";

const SITE = "https://site.test";
const answer = { do: "answer", question: "q", locked: "{}" } as const;
const started = { tell: "started", question: "q", nonce: "AAAA" } as const;
const refusal = (error: string) => new Refused(error, error);

function linked(t: TestContext, replies: (Orders | Error)[]) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_800_000_000_000 });
  const [turns, joins, sent, said]: [Turn[], unknown[], Work[], string[]] = [[], [], [], []];
  const leaving = new AbortController();
  let tell: (news: News) => void = () => undefined;
  const program = {
    listed: { machine: "m", lockKey: "", model: "" },
    listen: (onNews: (news: News) => void) => void (tell = onNews),
    join: async (site: string, at: number) => ({ tell: "joined" as const, at, signature: `for ${site}` }),
    send: (work: Work) => void sent.push(work),
  };
  const server = {
    site: SITE,
    join: async (machine: string, joined: object) => `pass ${joins.push({ machine, ...joined })}`,
    turn: async (turn: Turn) => {
      turns.push(turn);
      const reply = replies.shift() ?? [];
      if (reply instanceof Error) throw reply;
      return reply;
    },
  };
  const running = new MachineLink({ program, server, signal: leaving.signal, say: (line) => void said.push(line) }).run();
  t.after(() => leaving.abort());
  const pass = async (seconds: number) => {
    await new Promise(setImmediate);
    t.mock.timers.tick(seconds * 1000);
    await new Promise(setImmediate);
  };
  return { turns, joins, sent, said, running, leaving, pass, tell: (news: News) => tell(news) };
}

test("a machine joins with its signature, then takes a turn each second with what it did since the last", async (t) => {
  const { turns, joins, sent, pass, tell } = linked(t, [[answer]]);
  await pass(0);
  tell(started);
  await pass(1);

  assert.deepEqual(joins, [{ machine: "m", tell: "joined", at: 1_800_000_000, signature: `for ${SITE}` }]);
  assert.deepEqual(sent, [answer]);
  assert.deepEqual(turns, [{ pass: "pass 1", turn: 1, tells: [] }, { pass: "pass 1", turn: 2, tells: [started] }]);
});

test("a lot of news is sent over several turns, in order", async (t) => {
  const { turns, pass, tell } = linked(t, []);
  await pass(0);
  const news = Array.from({ length: 100 }, (_, at) => ({ ...started, nonce: String(at) }));
  for (const each of news) tell(each);
  await pass(1);
  await pass(1);

  assert.deepEqual(turns.map(({ tells }) => tells.length), [0, 64, 36]);
  assert.deepEqual(turns.flatMap(({ tells }) => tells), news);
});

test("a machine whose pass ran out drops what it was writing and joins again after ten seconds", async (t) => {
  const { turns, joins, sent, pass, tell } = linked(t, [[answer], refusal("pass")]);
  await pass(1);
  tell(started);
  await pass(9);
  const before = joins.length;
  await pass(1);

  assert.deepEqual([before, joins.length], [1, 2]);
  assert.deepEqual(sent, [answer, { do: "stop", question: "q" }]);
  assert.deepEqual(turns.at(-1), { pass: "pass 2", turn: 1, tells: [] });
});

test("an answer that is written isn't stopped when the machine joins again", async (t) => {
  const { sent, pass, tell } = linked(t, [[answer], refusal("turn")]);
  await pass(0);
  tell({ tell: "written", question: "q" });
  await pass(1);
  await pass(10);

  assert.deepEqual(sent, [answer]);
});

test("a machine the site won't have for now says why, and asks again every ten seconds", async (t) => {
  const { joins, said, pass } = linked(t, [refusal("needs-a-test"), refusal("needs-a-test")]);
  await pass(0);
  await pass(10);
  await pass(10);

  assert.equal(joins.length, 3);
  assert.deepEqual(said.filter((line) => line.startsWith("joining again")), ["joining again: needs-a-test", "joining again: needs-a-test"]);
});

test("a machine that is told to leave takes no more turns", async (t) => {
  const { running, leaving, turns, pass } = linked(t, []);
  await pass(0);
  leaving.abort();
  await running;

  assert.equal(found(turns.at(-1)).turn, 1);
});
