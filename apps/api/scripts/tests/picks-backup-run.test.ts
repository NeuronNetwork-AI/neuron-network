import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openPicks } from "../../picks/index.ts";
import type { StoryLine } from "../../picks/index.ts";
import { AppendLog } from "../../append-log/index.ts";
import { folder, reader, serveLog, downUrl, backup } from "./served-log.ts";
import { found } from "../../../../tests/shared/found.ts";

const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";

function pickServer(t: TestContext) {
  const dir = folder(t);
  const [log, story, copy] = [path.join(dir, "server.jsonl"), path.join(dir, "story.jsonl"), path.join(dir, "copy.jsonl")];
  const record = new AppendLog(log);
  const told = new AppendLog(story);
  const picks = openPicks({
    log: record,
    logged: () => {},
    story: (add) => {
      for (let n = 1; n <= 40; n++) {
        const line = { type: "line", n, chapter: 1, who: "lily", line: `Line ${n}.`, raw: `Line ${n}.` } as StoryLine;
        told.add(line);
        add(line, found(told.head));
      }
    },
    cast: [{ id: "lily", name: "Lily" }],
    chain: CHAIN,
    saved: null,
    onTaken: () => {},
  });
  const sendSheet = () => {
    const who = reader();
    const dealt = picks.deal({ wallet: who.wallet }, who.wallet);
    const { sign } = picks.prepare({ wallet: who.wallet, sheet: dealt.sheet, picks: dealt.lines.map(() => "good") });
    picks.submit({ message: sign, signature: who.sign(sign) });
  };
  const run = (url: string) => backup("picks-backup.ts", ["--url", url, "--out", copy, "--story", story]);
  const serve = () => serveLog(t, { file: log, name: "Picks", info: { picks: { record: record.info() } } });
  return { log, copy, record, sendSheet, run, serve };
}

async function copiedOnce(t: TestContext) {
  const here = pickServer(t);
  here.sendSheet();
  const server = await here.serve();
  const first = await here.run(server.url);
  assert.equal(first.code, 0, first.said);
  return { ...here, server, kept: fs.readFileSync(here.copy, "utf8") };
}

test("a first copy of the picks is checked against the story and the server's fingerprint", async (t) => {
  const here = pickServer(t);
  here.sendSheet();
  const server = await here.serve();

  const r = await here.run(server.url);

  assert.equal(r.code, 0, r.said);
  assert.match(r.said, /1 sheet from 1 wallet: 10 good, 0 not good, 0 not sure, on 10 lines; every entry and signature checks out/);
  assert.match(r.said, /every line picked is in the copy of the story/);
  assert.match(r.said, /, the same as the server's/);
  assert.equal(fs.readFileSync(here.copy, "utf8"), fs.readFileSync(here.log, "utf8"));
});

test("a second run of the picks' backup fetches only what's new", async (t) => {
  const { log, copy, sendSheet, run, server, kept } = await copiedOnce(t);
  sendSheet();
  server.asked.length = 0;

  const r = await run(server.url);

  assert.equal(r.code, 0, r.said);
  assert.deepEqual(server.asked, [`/feed/picks?from=${Buffer.byteLength(kept)}`]);
  assert.equal(fs.readFileSync(copy, "utf8"), fs.readFileSync(log, "utf8"));
});

test("a log of picks that no longer matches the copy exits 1", async (t) => {
  const { copy, run, server, kept } = await copiedOnce(t);
  const other = pickServer(t);
  other.sendSheet();
  other.sendSheet();
  server.file = other.log;

  const r = await run(server.url);

  assert.equal(r.code, 1, r.said);
  assert.match(r.said, /every entry and signature did NOT check out/);
  assert.ok(fs.readFileSync(copy, "utf8").startsWith(kept));
});

test("a log of picks shorter than the copy is said so and the copy is kept", async (t) => {
  const { log, copy, run, server, kept } = await copiedOnce(t);
  fs.writeFileSync(log, "");

  const r = await run(server.url);

  assert.match(r.said, /the server's log is shorter than the copy .*is now the only record of the rest/);
  assert.equal(fs.readFileSync(copy, "utf8"), kept);
});

test("with the server down the picks' backup fails and the copy is untouched", async (t) => {
  const { copy, run, kept } = await copiedOnce(t);

  const r = await run(await downUrl());

  assert.equal(r.code, 1, r.said);
  assert.match(r.said, /fetch failed/);
  assert.equal(fs.readFileSync(copy, "utf8"), kept);
});
