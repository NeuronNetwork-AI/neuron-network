"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Keypair } = require("@solana/web3.js");
const { ed25519 } = require("@noble/curves/ed25519");
const { z } = require("zod");
const { openStory, openFeed, openState, loadCast } = require("./index.cjs");

const LIMIT = { timeout: 20_000 };
const CAST_FILE = loadCast();
const INFO = { name: "a-model", bos: 1, fingerprint: "ab", blob_len: 9, max_seq: 100_000 };
const vocab = Array.from({ length: 256 }, (_, i) => Buffer.from([i]));
const address = () => Keypair.generate().publicKey;
const [PROGRAM, MODEL_AT] = [address(), address()];
const sign = (kp, message) => Buffer.from(ed25519.sign(Buffer.from(message, "utf8"), kp.secretKey.slice(0, 32))).toString("base64");
const spelled = (k) => [...String(k)].map((digit) => "bcdfghjklm"[digit]).join("a");
const bytes = (text) => [...Buffer.from(text, "utf8")];

function world() {
  const w = { sessions: new Map(), asked: [], breaks: 0, slot: 10, restarts: 0, chains: 1, keepsChain: true, count: 0, reply: null };
  w.genesis = [address().toBase58(), address().toBase58(), address().toBase58()];
  w.boot = (fresh) => ({
    llm: {}, keys: null, model: { vocab, parts: [], address: MODEL_AT },
    node: { fresh, url: "http://node.test", program: PROGRAM, genesis: { genesis_blockhash: w.genesis[w.chains - 1] }, connection: { getSlot: async () => ++w.slot } },
  });
  w.chain = w.boot(true);
  w.restart = async () => {
    w.restarts += 1;
    if (!w.keepsChain) w.chains += 1;
    w.chain = w.boot(!w.keepsChain);
  };
  const answer = (prompt) => {
    const question = prompt.split("user\n").pop().split("<|im_end|>")[0];
    const k = ++w.count;
    const own = w.reply && w.reply(question, k);
    if (own !== null && own !== undefined) return own;
    const words = ["Wo", "it", "tho", "pla"].map((start) => start + spelled(k)).join(" ");
    return /^What does|asks/.test(question) ? `"${words}!"` : `${words}.`;
  };
  w.Session = class {
    constructor(model, key) { this.model = model; this.session = key; }
    get at() { return w.sessions.get(this.session.toBase58()); }
    static async create(llm, model, { prompt }) {
      const s = new this(model, address());
      w.sessions.set(s.session.toBase58(), { tokens: [], done: 1 });
      s.lastTx = await s.append(prompt);
      return s;
    }
    static async attach(llm, model, key) { return new this(model, key); }
    async append(tokens) {
      if (w.breaks > 0) { w.breaks -= 1; throw new Error("the node went away"); }
      this.at.tokens.push(...tokens);
      this.at.nPrompt = this.at.tokens.length;
      this.at.done = 0;
      w.asked.push(Buffer.from(tokens).toString());
      return `tx${w.asked.length}`;
    }
    async rewind(n) {
      if (this.at.done === 0) throw new Error("the answer isn't finished");
      this.at.tokens.length = n;
    }
    async close() { w.sessions.delete(this.session.toBase58()); }
    async read() { if (!this.at) throw new Error("gone"); return { ...this.at, tokens: [...this.at.tokens] }; }
    async run({ onTokens, onProgress }) {
      const tokens = bytes(answer(this.text(this.at.tokens)));
      if (onProgress) onProgress({ sent: 1, writing: true });
      if (onTokens) onTokens(tokens);
      this.at.tokens.push(...tokens);
      this.at.done = 1;
      return { tokens, done: 1, sent: 2, slots: [1, 2], ms: 5 };
    }
    text(tokens) { return Buffer.from(tokens).toString("utf8"); }
  };
  w.questions = () => w.asked.map((a) => (a.split("user\n")[1] || "").split("<|im_end|>")[0]).filter(Boolean);
  return w;
}

function place(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-story-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function told(dir, w, { turns = 4, profiles = null, picks = null, ...more } = {}) {
  const feed = openFeed({ recording: true });
  const state = openState({ file: path.join(dir, "state.json"), model: INFO.name });
  const saved = state.load();
  if (saved) feed.restore(saved);
  const said = [];
  const story = await openStory({
    state, saved, feed, info: INFO, encode: async (text) => bytes(text), castFile: CAST_FILE, seed: 6,
    chain: () => w.chain, restart: w.restart, onNewChain: () => {}, Session: w.Session, lane: false, kept: w.keepsChain,
    turns, seasonTurns: Infinity, pauseMs: 0, sleep: async () => {}, soFar: false, asks: { file: path.join(dir, "asks.jsonl") }, recordFile: path.join(dir, "story.jsonl"), pages: null,
    stopping: () => false, debug: false, log: (m) => said.push(m), ...more,
  });
  await story.carryOn({ picks, profiles });
  const events = (type) => feed.recorded.filter((e) => e.type === type);
  return { story, feed, state, said, events };
}
const entriesOf = (dir, name = "story.jsonl") => fs.readFileSync(path.join(dir, name), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const ask = (story, to, kp = Keypair.generate()) => {
  const { sign: message } = story.asks.prepare({ wallet: kp.publicKey.toBase58(), to, text: "What is it?" }, to);
  return story.asks.submit({ message, signature: sign(kp, message) }, to);
};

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
  assert.deepEqual([start.type, start.genesis, start.next, start.sampling.maxNew], ["start", w.genesis[0], 1, 40]);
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
  assert.deepEqual(answered.map((e) => [e.n, e.who, e.prompt, e.ask.id]), [[2, "max", 'A reader of the story asks Max: "What is it?" What does Max say?', id]]);
  const log = entriesOf(dir, "asks.jsonl");
  assert.deepEqual(log.map((e) => [e.type, e.id, e.line]), [["asked", id, undefined], ["answered", id, answered[0].line]]);
});

test("an answer that is empty, copies a recent line or can't be shown is drawn again, and the third in a row passes the turn", LIMIT, async (t) => {
  const dir = place(t);
  const w = world();
  const answers = [];
  w.reply = (question) => (question.includes("asks Max") ? answers.shift() ?? "" : null);
  const { story, events } = await told(dir, w, { turns: 5 });
  ask(story, "max");
  answers.push("no quotes", '"What is it? What does Max say?"', '"This is shit."', "Unquoted first try", "", '"Fine words follow here."');
  await story.run();
  assert.deepEqual(events("pass").map((e) => [e.n, e.who, e.ask.again]), [[2, "max", true]]);
  assert.deepEqual(entriesOf(dir).find((e) => e.type === "pass").dropped, ["empty", "echo", "blocked"]);
  assert.deepEqual(entriesOf(dir).find((e) => e.ask && e.type === "line").dropped, ["empty", "empty"]);
  assert.equal(events("retry").length, 4);
  const read = Buffer.from([...w.sessions.values()][0].tokens).toString();
  for (const unused of ["no quotes", "This is shit.", "Unquoted first try"]) assert.equal(read.includes(unused), false, unused);
});

test("the model reads only what viewers saw: what a line doesn't use is taken back", LIMIT, async (t) => {
  const w = world();
  w.reply = (question) => (question.startsWith("What does") ? '"Seen words are here!" And unseen ones follow' : null);
  const { story } = await told(place(t), w, { turns: 2 });
  await story.run();
  const text = Buffer.from([...w.sessions.values()][0].tokens).toString();
  assert.ok(text.endsWith('"Seen words are here!"'), text.slice(-60));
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
  const moved = [];
  const { story, events } = await told(dir, w, { turns: 3, seasonTurns: 2, onNewChain: (genesis) => moved.push(genesis) });
  await story.run();
  assert.deepEqual([moved, story.chainNo, story.info().turnsOnChain], [[w.genesis[1]], 2, 1]);
  assert.deepEqual(events("chain").map((e) => [e.chain, e.reason]), [[2, "scheduled fresh chain"]]);
  const [, before, after] = events("end").map((e) => e.session);
  assert.notEqual(after, before);
  assert.deepEqual(entriesOf(dir).filter((e) => e.type === "start").map((e) => [e.chain, e.genesis]), [[1, w.genesis[0]], [2, w.genesis[1]]]);
  assert.match(story.asks.prepare({ wallet: address().toBase58(), to: "ben", text: "What is it?" }).sign, new RegExp(`Chain: ${w.genesis[1]}`));
});

test("what the story says of itself, before its first line and once it has answered a question, is what the written contract says", LIMIT, async (t) => {
  const { paths } = JSON.parse(fs.readFileSync(path.join(__dirname, "../contract/openapi.json"), "utf8"));
  const { properties } = paths["/rpc/info"].get.responses["200"].content["application/json"].schema;
  const against = (info) => {
    const { turn, ...says } = JSON.parse(JSON.stringify(info));
    for (const [name, value] of Object.entries(says)) assert.deepEqual(z.fromJSONSchema(properties[name]).safeParse(value).error?.issues ?? [], [], name);
    return says;
  };
  const { story } = await told(place(t), world(), { turns: 4 });
  assert.equal(against(story.info()).session, null);
  ask(story, "max");
  await story.run();

  const says = against(story.info());

  assert.ok(says.turns.some((line) => line.ask), "no line answers the question");
});

test("after a restart on the same chain the story goes on: same session, next turn, waiting question", LIMIT, async (t) => {
  const dir = place(t);
  const w = world();
  const first = await told(dir, w, { turns: 5 });
  await first.story.run();
  const { id } = ask(first.story, "lily");
  first.story.save();
  w.chain = w.boot(false);
  const [key, session] = [...w.sessions.entries()][0];
  session.done = 0;
  const { story, events, said } = await told(dir, w, { turns: 8 });
  assert.equal(said[0], `the story session ${key} carries on`);
  assert.equal(story.asks.info().waiting, 1);
  await story.run();
  assert.deepEqual(events("end").map((e) => e.n), [6, 7, 8]);
  assert.equal(events("end").find((e) => e.ask).ask.id, id);
  assert.deepEqual(events("chain").map((e) => [e.chain, e.reason, e.kept]), [[1, "update", true]]);
  assert.deepEqual(events("chapter").map((e) => e.chapter), [2]);
  assert.deepEqual([w.sessions.size, w.restarts], [1, 0]);
});

test("a saved story from an older chain goes on with a new chain's number, a new session and no old questions", LIMIT, async (t) => {
  const dir = place(t);
  const first = await told(dir, world(), { turns: 3 });
  await first.story.run();
  const kp = Keypair.generate();
  ask(first.story, "lily", kp);
  first.story.save();
  const w = world();
  w.count = 50;
  const { story, events } = await told(dir, w, { turns: 4 });
  await story.run();
  assert.deepEqual([story.chainNo, story.sameChain, story.asks.info().waiting, w.sessions.size], [2, false, 0, 1]);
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
      assert.equal(state.load().n, 2);
    }
    return null;
  };
  await story.run();
  assert.deepEqual(events("skip").map((e) => e.n), [2]);
  assert.equal(state.load().n, 3);
});

test("a chapter ends after 16 turns, and the next one begins from its last narration when that is on", LIMIT, async (t) => {
  for (const soFar of [true, false]) {
    const w = world();
    const { story, events } = await told(place(t), w, { turns: 17, soFar });
    await story.run();
    assert.equal(events("chapter").length, 1);
    const [{ tokens }] = w.sessions.values();
    assert.equal(Buffer.from(tokens).toString().split("user\n").length - 1, 1);
    const narration = events("end").filter((e) => e.who === "narrator" && e.n < 17).at(-1).line;
    const question = w.questions().at(-1);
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

test("a line kept in the record can be dealt to readers under its hash there", LIMIT, async (t) => {
  const dealt = [];
  const picks = { addLine: (entry, hash) => dealt.push([entry.type, entry.n, hash]), info: () => ({}), toJSON: () => null };
  const { story } = await told(place(t), world(), { turns: 1, picks });
  await story.run();
  assert.deepEqual(dealt.map(([type, n]) => [type, n]), [["start", undefined], ["line", 1]]);
  assert.equal(dealt[1][2], story.record.head);
});
