import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openProfiles } from "../../profile/index.ts";
import { folder, reader, serveLog, downUrl, backup } from "./served-log.ts";

const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";

function profileServer(t: TestContext) {
  const dir = folder(t);
  const [log, copy] = [path.join(dir, "server.jsonl"), path.join(dir, "copy.jsonl")];
  const profiles = openProfiles({
    file: log,
    asked: () => {},
    picked: () => {},
    cast: [{ id: "lily", name: "Lily" }],
    loves: ["the moon"],
    chain: CHAIN,
    chainNo: () => 1,
    chapterAt: () => "2026-12-20T12:00:00.000Z",
    turnMs: () => 0,
    saved: null,
    site: "https://site.test",
    fonts: path.join(dir, "no-fonts"),
    emit: () => {},
    log: () => {},
  });
  const saveProfile = (name: string) => {
    const who = reader();
    const { sign } = profiles.prepare({ wallet: who.wallet, visit: false, character: { name, trait: "shy", type: "cat", love: "the moon" } }, who.wallet);
    profiles.submit({ message: sign, signature: who.sign(sign) }, who.wallet);
  };
  const run = (url: string) => backup("profiles-backup.ts", ["--url", url, "--out", copy, "--story", path.join(dir, "no-story.jsonl")]);
  const serve = () => serveLog(t, { file: log, name: "Profiles", info: { guests: { record: profiles.status().record } } });
  return { log, copy, saveProfile, run, serve };
}

async function copiedOnce(t: TestContext) {
  const here = profileServer(t);
  here.saveProfile("Mia");
  const server = await here.serve();
  const first = await here.run(server.url);
  assert.equal(first.code, 0, first.said);
  return { ...here, server, kept: fs.readFileSync(here.copy, "utf8") };
}

test("a first copy of the profiles is checked against the server's fingerprint", async (t) => {
  const here = profileServer(t);
  here.saveProfile("Mia");
  const server = await here.serve();

  const r = await here.run(server.url);

  assert.equal(r.code, 0, r.said);
  assert.match(r.said, /1 signed profile from 1 wallet \(0 with a display name\), 0 visits, 0 lines of readers' characters; every entry and signature checks out/);
  assert.match(r.said, /, the same as the server's/);
  assert.equal(fs.readFileSync(here.copy, "utf8"), fs.readFileSync(here.log, "utf8"));
});

test("a second run of the profiles' backup fetches only what's new", async (t) => {
  const { log, copy, saveProfile, run, server, kept } = await copiedOnce(t);
  saveProfile("Pip");
  server.asked.length = 0;

  const r = await run(server.url);

  assert.equal(r.code, 0, r.said);
  assert.deepEqual(server.asked, [`/feed/profiles?from=${Buffer.byteLength(kept)}`]);
  assert.equal(fs.readFileSync(copy, "utf8"), fs.readFileSync(log, "utf8"));
});

test("a log of profiles that no longer matches the copy exits 1", async (t) => {
  const { copy, run, server, kept } = await copiedOnce(t);
  const other = profileServer(t);
  other.saveProfile("Juniper");
  other.saveProfile("Pip");
  server.file = other.log;

  const r = await run(server.url);

  assert.equal(r.code, 1, r.said);
  assert.match(r.said, /every entry and signature did NOT check out/);
  assert.ok(fs.readFileSync(copy, "utf8").startsWith(kept));
});

test("a log of profiles shorter than the copy is said so and the copy is kept", async (t) => {
  const { log, copy, run, server, kept } = await copiedOnce(t);
  fs.writeFileSync(log, "");

  const r = await run(server.url);

  assert.match(r.said, /the server's log is shorter than the copy .*is now the only record of the rest/);
  assert.equal(fs.readFileSync(copy, "utf8"), kept);
});

test("with the server down the profiles' backup fails and the copy is untouched", async (t) => {
  const { copy, run, kept } = await copiedOnce(t);

  const r = await run(await downUrl());

  assert.equal(r.code, 1, r.said);
  assert.match(r.said, /fetch failed/);
  assert.equal(fs.readFileSync(copy, "utf8"), kept);
});
