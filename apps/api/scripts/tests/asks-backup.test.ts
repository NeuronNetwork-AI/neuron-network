import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { folder, reader, serveLog, downUrl, backup } from "./served-log.ts";

const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";
const FOOTER = "Signing this costs nothing and moves no funds. The question is public.";

function question(id: string, text: string) {
  const who = reader();
  const message = `Neuron Network: a question for the live story\n\nTo: Lily\nQuestion: ${text}\n\nWallet: ${who.wallet}\nChain: ${CHAIN}\nTime: 2026-12-20T12:00:00.000Z\n\n${FOOTER}`;
  return `${JSON.stringify({ type: "asked", id, wallet: who.wallet, to: "lily", text, chain: CHAIN, message, signature: who.sign(message) })}\n`;
}

function paths(t: TestContext) {
  const dir = folder(t);
  return { log: path.join(dir, "server.jsonl"), copy: path.join(dir, "copy.jsonl") };
}

const run = (url: string, copy: string) => backup("asks-backup.ts", ["--url", url, "--out", copy]);

async function copiedOnce(t: TestContext) {
  const { log, copy } = paths(t);
  fs.writeFileSync(log, question("a", "What is it?"));
  const server = await serveLog(t, { file: log, name: "Asks" });
  const first = await run(server.url, copy);
  assert.equal(first.code, 0, first.said);
  return { log, copy, server, kept: fs.readFileSync(copy, "utf8") };
}

test("a first copy of the questions is the server's log, checked", async (t) => {
  const { log, copy } = paths(t);
  fs.writeFileSync(log, question("a", "What is it?") + question("b", "Who is it?"));
  const server = await serveLog(t, { file: log, name: "Asks" });

  const r = await run(server.url, copy);

  assert.equal(r.code, 0, r.said);
  assert.match(r.said, /2 questions from 2 wallets, 0 answered; every signature checks out/);
  assert.equal(fs.readFileSync(copy, "utf8"), fs.readFileSync(log, "utf8"));
});

test("a second run of the questions' backup fetches only what's new", async (t) => {
  const { log, copy, server, kept } = await copiedOnce(t);
  const added = question("b", "Who is it?");
  fs.appendFileSync(log, added);
  server.asked.length = 0;

  const r = await run(server.url, copy);

  assert.equal(r.code, 0, r.said);
  assert.deepEqual(server.asked, [`/feed/ask?from=${Buffer.byteLength(kept)}`]);
  assert.equal(fs.readFileSync(copy, "utf8"), kept + added);
});

test("a log of questions that no longer matches the copy exits 1", async (t) => {
  const { log, copy, server, kept } = await copiedOnce(t);
  fs.writeFileSync(log, question("c", "Where did the old moon go to?") + question("d", "Who took it?"));

  const r = await run(server.url, copy);

  assert.equal(r.code, 1, r.said);
  assert.match(r.said, /line 2 isn't JSON/);
  assert.ok(fs.readFileSync(copy, "utf8").startsWith(kept));
});

test("a log of questions shorter than the copy is said so and the copy is kept", async (t) => {
  const { log, copy, server, kept } = await copiedOnce(t);
  fs.writeFileSync(log, "");

  const r = await run(server.url, copy);

  assert.match(r.said, /the server's log is shorter than the copy .*is now the only record of the rest/);
  assert.equal(fs.readFileSync(copy, "utf8"), kept);
});

test("with the server down the questions' backup fails and the copy is untouched", async (t) => {
  const { copy, kept } = await copiedOnce(t);

  const r = await run(await downUrl(), copy);

  assert.equal(r.code, 1, r.said);
  assert.match(r.said, /fetch failed/);
  assert.equal(fs.readFileSync(copy, "utf8"), kept);
});
