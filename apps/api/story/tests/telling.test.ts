import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { Keypair } from "@solana/web3.js";
import type { Picks } from "../ports.ts";
import { found } from "../../../../tests/shared/found.ts";
import { INFO, address, ask, entriesOf, keypair, place, told, world } from "./fixtures/world.ts";

const LIMIT = { timeout: 20_000 };

test("the narrator opens the chapter and comes in every third turn, and nobody speaks twice in a row", LIMIT, async (t) => {
  const { story, events } = await told(place(t), world(), { turns: 9 });
  await story.run();
  const who = events("end").map((e) => e.who);
  assert.deepEqual(who.map((w) => w === "narrator"), [true, false, false, true, false, false, true, false, false]);
  const friends = who.filter((w) => w !== "narrator");
  for (let i = 1; i < friends.length; i++) assert.notEqual(friends[i], friends[i - 1]);
  assert.equal(new Set(friends).size, 3);
});

test("every line is kept in the record with its question, after an entry that says how to follow it", LIMIT, async (t) => {
  const dir = place(t);
  const w = world();
  const { story, events } = await told(dir, w, { turns: 2 });
  await story.run();
  const [start, ...lines] = entriesOf(dir);
  assert.deepEqual([start?.type, start?.genesis, start?.next, (start?.sampling as { maxNew: number }).maxNew], ["start", w.genesis[0], 1, 40]);
  assert.deepEqual(lines.map((l) => [l.type, l.n, l.question, l.line]), events("end").map((e) => ["line", e.n, e.prompt, e.line]));
  assert.deepEqual(w.questions(), lines.map((l) => l.question));
});

test("a reader's question is that character's next turn, and the answer is logged for it", LIMIT, async (t) => {
  const dir = place(t);
  const w = world();
  const { story, events } = await told(dir, w, { turns: 4 });
  const { id } = ask(story, "max");
  await story.run();
  const answered = events("end").filter((e) => e.ask);
  assert.deepEqual(answered.map((e) => [e.n, e.who, e.prompt, e.ask?.id]), [[2, "max", 'A reader of the story asks Max: "What is it?" What does Max say?', id]]);
  const log = entriesOf(dir, "asks.jsonl");
  assert.deepEqual(log.map((e) => [e.type, e.id, e.line]), [["asked", id, undefined], ["answered", id, answered[0]?.line]]);
});

test("an answer that is empty, copies a recent line or can't be shown is drawn again, and the third in a row passes the turn", LIMIT, async (t) => {
  const dir = place(t);
  const w = world();
  const answers: string[] = [];
  w.reply = (question) => (question.includes("asks Max") ? answers.shift() ?? "" : null);
  const { story, events } = await told(dir, w, { turns: 5 });
  ask(story, "max");
  answers.push("no quotes", '"What is it? What does Max say?"', '"This is shit."', "Unquoted first try", "", '"Fine words follow here."');
  await story.run();
  assert.deepEqual(events("pass").map((e) => [e.n, e.who, e.ask?.again]), [[2, "max", true]]);
  assert.deepEqual(entriesOf(dir).find((e) => e.type === "pass")?.dropped, ["empty", "echo", "blocked"]);
  assert.deepEqual(entriesOf(dir).find((e) => e.ask && e.type === "line")?.dropped, ["empty", "empty"]);
  assert.equal(events("retry").length, 4);
  const read = Buffer.from(found([...w.sessions.values()][0]).tokens).toString();
  for (const unused of ["no quotes", "This is shit.", "Unquoted first try"]) assert.equal(read.includes(unused), false, unused);
});

test("the model reads only what viewers saw: what a line doesn't use is taken back", LIMIT, async (t) => {
  const w = world();
  w.reply = (question) => (question.startsWith("What does") ? '"Seen words are here!" And unseen ones follow' : null);
  const { story } = await told(place(t), w, { turns: 2 });
  await story.run();
  const text = Buffer.from(found([...w.sessions.values()][0]).tokens).toString();
  assert.ok(text.endsWith('"Seen words are here!"'), text.slice(-60));
});

test("each character signs its own turns, and the account that pays for steps is topped up before each", LIMIT, async (t) => {
  const w = world();
  const voices = Object.fromEntries(["narrator", "lily", "ben", "max"].map((id) => [id, keypair()]));
  let topUps = 0;
  w.chain.keys = { voices };
  w.chain.llm = { fundStepPayer: async () => { topUps += 1; } };
  const signed: Keypair[][] = [];
  const { create } = w.Session;
  w.Session.create = async function (llm, model, first) { signed.push(first.cosigners); return create.call(this, llm, model, first); };
  const { append } = w.Session.prototype;
  w.Session.prototype.append = async function (tokens, maxNew, cosigners) { if (cosigners) signed.push(cosigners); return append.call(this, tokens); };
  const { story, events } = await told(place(t), w, { turns: 4 });
  await story.run();
  assert.deepEqual(signed, events("end").map(({ who }) => [voices[who]]));
  assert.equal(topUps, 4);
});

test("a failed turn is written again on the restarted chain, in a new chapter", LIMIT, async (t) => {
  const w = world();
  const { story, events, said } = await told(place(t), w, { turns: 3 });
  w.reply = (question, k) => { if (k === 1) w.breaks = 1; return null; };
  await story.run();
  assert.deepEqual([w.restarts, w.sessions.size, story.chainNo], [1, 1, 1]);
  assert.deepEqual(events("end").map((e) => e.n), [1, 2, 3]);
  assert.deepEqual([events("skip").map((e) => e.n), events("chapter").map((e) => e.chapter)], [[2], [2]]);
  assert.ok(said.includes("turn 2 failed (1/5): the node went away"));
});

test("five failures in a row end the story with the error", LIMIT, async (t) => {
  const w = world();
  w.breaks = 99;
  const { story, events } = await told(place(t), w);
  await assert.rejects(story.run(), { message: "the node went away" });
  assert.deepEqual([w.restarts, events("skip").length], [4, 5]);
});

test("failures with a told turn between them don't add up, however many there are", LIMIT, async (t) => {
  const w = world();
  const { story, events, said } = await told(place(t), w, { turns: 7 });
  w.reply = () => { w.breaks = 1; return null; };
  await story.run();
  assert.deepEqual(events("end").map((e) => e.n), [1, 2, 3, 4, 5, 6, 7]);
  const failed = said.filter((line) => line.includes(" failed ("));
  assert.equal(failed.length, 6);
  assert.ok(failed.every((line) => line.includes("(1/5)")), failed.join("\n"));
});

test("a turn that fails because the server is stopping waits, and restarts nothing", LIMIT, async (t) => {
  const w = world();
  w.breaks = 1;
  const { story, events } = await told(place(t), w, { stopping: () => true });
  const ended = await Promise.race([story.run().then(() => "ended"), new Promise((r) => setTimeout(r, 50, "waiting"))]);
  assert.deepEqual([ended, w.restarts, events("skip").length], ["waiting", 0, 0]);
});

test("a story that moves to a new chain tells the others, and its questions are signed for that chain", LIMIT, async (t) => {
  const dir = place(t);
  const w = world();
  w.keepsChain = false;
  const moved: string[] = [];
  const { story, events } = await told(dir, w, { turns: 3, seasonTurns: 2, onNewChain: (genesis) => moved.push(genesis) });
  await story.run();
  assert.deepEqual([moved, story.chainNo, story.info().turnsOnChain], [[w.genesis[1]], 2, 1]);
  assert.deepEqual(events("chain").map((e) => [e.chain, e.reason]), [[2, "scheduled fresh chain"]]);
  const [, before, after] = events("end").map((e) => e.session);
  assert.notEqual(after, before);
  assert.deepEqual(entriesOf(dir).filter((e) => e.type === "start").map((e) => [e.chain, e.genesis]), [[1, w.genesis[0]], [2, w.genesis[1]]]);
  assert.match(found(story.asks).prepare({ wallet: address().toBase58(), to: "ben", text: "What is it?" }, "?").sign, new RegExp(`Chain: ${w.genesis[1]}`));
});

test("what the story says of itself, before its first line and once it has answered a question, is what the written contract says", LIMIT, async (t) => {
  const { paths } = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../../contract/openapi.json"), "utf8"));
  const { properties } = paths["/rpc/info"].get.responses["200"].content["application/json"].schema;
  const against = (info: object) => {
    const { turn, ...says } = JSON.parse(JSON.stringify(info));
    for (const [name, value] of Object.entries(says)) assert.deepEqual(z.fromJSONSchema(properties[name]).safeParse(value).error?.issues ?? [], [], name);
    return says;
  };
  const { story } = await told(place(t), world(), { turns: 4 });
  assert.equal(against(story.info()).session, null);
  ask(story, "max");
  await story.run();

  const says = against(story.info());

  assert.ok(says.turns.some((line: { ask?: object }) => line.ask), "no line answers the question");
});

test("after a restart on the same chain the story goes on: same session, next turn, waiting question", LIMIT, async (t) => {
  const dir = place(t);
  const w = world();
  const first = await told(dir, w, { turns: 5 });
  await first.story.run();
  const { id } = ask(first.story, "lily");
  first.story.save();
  w.chain = w.boot(false);
  const [key, session] = found([...w.sessions.entries()][0]);
  session.done = 0;
  const { story, events, said } = await told(dir, w, { turns: 8 });
  assert.equal(said[0], `the story session ${key} carries on`);
  assert.equal(story.asks?.info().waiting, 1);
  await story.run();
  assert.deepEqual(events("end").map((e) => e.n), [6, 7, 8]);
  assert.equal(events("end").find((e) => e.ask)?.ask?.id, id);
  assert.deepEqual(events("chain").map((e) => [e.chain, e.reason, e.kept]), [[1, "update", true]]);
  assert.deepEqual(events("chapter").map((e) => e.chapter), [2]);
  assert.deepEqual([w.sessions.size, w.restarts], [1, 0]);
});

test("a saved story from an older chain goes on with a new chain's number, a new session and no old questions", LIMIT, async (t) => {
  const dir = place(t);
  const first = await told(dir, world(), { turns: 3 });
  await first.story.run();
  const kp = keypair();
  ask(first.story, "lily", kp);
  first.story.save();
  const w = world();
  w.count = 50;
  const { story, events } = await told(dir, w, { turns: 4 });
  await story.run();
  assert.deepEqual([story.chainNo, story.sameChain, story.asks?.info().waiting, w.sessions.size], [2, false, 0, 1]);
  assert.deepEqual(events("end").map((e) => e.n), [4]);
  assert.equal(ask(story, "lily", kp).ok, true);
});

test("a stop in the middle of a turn saves that turn to be written again, and a story not begun saves nothing", LIMIT, async (t) => {
  const dir = place(t);
  const w = world();
  const { story, state, events } = await told(dir, w, { turns: 2 });
  story.save();
  assert.equal(state.load(), null);
  w.reply = (question, k) => {
    if (k === 2) {
      story.leaveTurn();
      story.save();
      assert.equal(state.load()?.n, 2);
    }
    return null;
  };
  await story.run();
  assert.deepEqual(events("skip").map((e) => e.n), [2]);
  assert.equal(state.load()?.n, 3);
});

test("a line that was told is not told again, nor its reader answered twice, when the chain goes away right after it", LIMIT, async (t) => {
  const dir = place(t);
  const w = world();
  const { story, state } = await told(dir, w, { turns: 4, log: (line) => { if (/^ +2 /.test(line)) w.sessions.clear(); } });
  ask(story, "ben");
  ask(story, "lily");
  ask(story, "max");
  await assert.rejects(story.run());
  assert.equal(state.load()?.n, 3);

  const again = await told(dir, w, { turns: 4 });
  await again.story.run();

  assert.deepEqual(entriesOf(dir).filter((e) => e.type === "line").map((e) => e.n), [1, 2, 3, 4]);
  const answered = entriesOf(dir, "asks.jsonl").filter((e) => e.type === "answered").map((e) => e.id);
  assert.equal(new Set(answered).size, answered.length);
});

test("a chapter ends after 16 turns, and the next one begins from its last narration when that is on", LIMIT, async (t) => {
  for (const soFar of [true, false]) {
    const w = world();
    const { story, events } = await told(place(t), w, { turns: 17, soFar });
    await story.run();
    assert.equal(events("chapter").length, 1);
    const { tokens } = found([...w.sessions.values()][0]);
    assert.equal(Buffer.from(tokens).toString().split("user\n").length - 1, 1);
    const narration = events("end").filter((e) => e.who === "narrator" && e.n < 17).at(-1)?.line;
    const question = found(w.questions().at(-1));
    assert.equal(question.startsWith(soFar ? `The story so far: ${narration} The story goes on: ` : "The story begins: "), true, question);
  }
});

test("a chapter also ends when the narrator ends the story, and when the session has no room for another turn", LIMIT, async (t) => {
  const w = world();
  w.reply = (question, k) => (k === 4 ? "They lived happily ever after." : null);
  const ended = await told(place(t), w, { turns: 5 });
  await ended.story.run();
  assert.deepEqual(ended.events("chapter").map((e) => e.chapter), [2]);
  const crowded = await told(place(t), world(), { turns: 2, info: { ...INFO, max_seq: 300 } });
  await crowded.story.run();
  assert.equal(crowded.events("chapter").length, 2);
});

test("a topic a friend keeps bringing up becomes what it likes, every sixth turn, and the next chapter's question says so", LIMIT, async (t) => {
  const w = world();
  const kites: Record<string, string[]> = { Lily: ["I see a kite!", "Kites fly so high up there!"], Ben: [], Max: [] };
  w.reply = (question) => {
    const line = kites[question.match(/^What does (\w+) say/)?.[1] ?? ""]?.shift();
    return line ? `"${line}"` : null;
  };
  const { story, events } = await told(place(t), w, { turns: 17 });

  await story.run();

  assert.deepEqual(events("cast").map((e) => [e.changed, e.cast.map((c) => c.traits)]), [[["lily"], [["kites"], [], [], []]]]);
  assert.match(w.questions().at(-1) ?? "", /\(Lily keeps talking about kites\.\)/);
});

test("a line kept in the record can be dealt to readers under its hash there", LIMIT, async (t) => {
  const dealt: unknown[][] = [];
  const picks: Picks = { addLine: (entry: { type?: string; n?: number }, hash) => dealt.push([entry.type, entry.n, hash]), info: () => ({}), toJSON: () => null };
  const { story } = await told(place(t), world(), { turns: 1, picks });
  await story.run();
  assert.deepEqual(dealt.map(([type, n]) => [type, n]), [["start", undefined], ["line", 1]]);
  assert.equal(dealt[1]?.[2], found(story.record).head);
});
