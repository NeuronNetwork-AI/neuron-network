"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { Keypair } = require("@solana/web3.js");
const { checkLog } = require("../../append-log/index.ts");
const { check } = require("../../scripts/asks-backup.ts");
const { openFeed, openState, pages } = require("../index.ts");
const { FakeSolana } = require("./fixtures/solana.ts");
const { tellIt } = require("./fixtures/telling-it-again.ts");
const { INFO, place } = require("./fixtures/world.ts");

const LIMIT = { timeout: 30_000 };
const BEFORE = path.join(__dirname, "fixtures", "written-by-the-first-version");
const before = (name) => fs.readFileSync(path.join(BEFORE, name), "utf8");
const DAY_AFTER = Date.parse("2026-12-07T00:00:00.000Z");
const RECORDER = Keypair.fromSeed(new Uint8Array(32).fill(5));

test("the same answers from the model give the same events, prompts, words in the log and saved files as the first version, byte for byte", LIMIT, async (t) => {
  const dir = place(t);

  const { stoppedAt, ...told } = await tellIt(dir, t.mock.timers);

  const expected = JSON.parse(before("told.json"));
  for (const part of Object.keys(expected)) assert.deepEqual(JSON.parse(JSON.stringify(told))[part], expected[part], part);
  assert.equal(stoppedAt, before("stopped.json"));
  for (const name of ["story.jsonl", "asks.jsonl", "state.json"]) assert.equal(fs.readFileSync(path.join(dir, name), "utf8"), before(name), name);
});

test("a story saved by the first version in the middle of a turn is still read, and its viewers go on where they were", (t) => {
  const file = path.join(place(t), "state.json");
  fs.writeFileSync(file, before("stopped.json"));
  const feed = openFeed();

  const saved = openState({ file, model: INFO.name }).load();
  feed.restore(saved);

  assert.deepEqual([saved.n, saved.chapter, saved.asks.pending.length], [15, 2, 1]);
  assert.deepEqual([feed.run, feed.toJSON().seq], [saved.run, saved.seq]);
});

test("the first version's record and its log of questions still check out", () => {
  assert.deepEqual(checkLog(path.join(BEFORE, "story.jsonl")).problems, []);
  assert.deepEqual(check(before("asks.jsonl")), { problems: [], lines: 6, questions: 3, wallets: 3, answered: 3 });
});

test("the first version's record is posted to Solana in the same transactions, byte for byte, with and without a fee for going first", LIMIT, async (t) => {
  for (const [priority, posted, noted] of [[0, "posted.json", "pages.jsonl"], [1000, "posted-first.json", "pages-first.jsonl"]]) {
    const solana = new FakeSolana(RECORDER);
    const log = path.join(place(t), "pages.jsonl");
    const poster = new pages.Pages({ file: path.join(BEFORE, "story.jsonl"), connection: solana, recorder: RECORDER, log, priority, now: () => DAY_AFTER, say: () => {}, pause: async () => {} });

    await poster.catchUp();

    assert.deepEqual(solana.raw, JSON.parse(before(posted)));
    assert.equal(fs.readFileSync(log, "utf8"), before(noted));
  }
});
