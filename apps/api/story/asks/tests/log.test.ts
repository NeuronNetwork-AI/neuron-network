import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import type { StoryEvent } from "../../events.ts";
import type { NotedAsk } from "../../ports.ts";
import { found } from "../../../../../tests/shared/found.ts";
import { openAsks } from "../log.ts";
import type { AsksParts } from "../log.ts";
import { check } from "../../../scripts/asks-backup.ts";

const CHAIN = "2EKBd5zBYwfEQmZjZx1cQcWc5DqV7mLk4o6uDKQmFm6B";
const CAST = [{ id: "lily", name: "Lily" }, { id: "ben", name: "Ben" }];
const sign = (kp: Keypair, message: string) => Buffer.from(ed25519.sign(Buffer.from(message, "utf8"), kp.secretKey.slice(0, 32))).toString("base64");

function opened(t: TestContext, more: Partial<AsksParts> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-asks-log-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "deep", "asks.jsonl");
  const noted: NotedAsk[] = [];
  const events: StoryEvent[] = [];
  const said: string[] = [];
  const asks = openAsks({ file, cast: CAST, chain: CHAIN, saved: null, onNoted: (e) => noted.push(e), emit: (e) => events.push(e), log: (m) => said.push(m), ...more });
  const entries = () => fs.readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const ask = (to = "lily", kp = Keypair.generate()) => {
    const { sign: message } = asks.prepare({ wallet: kp.publicKey.toBase58(), to, text: "What is it?" }, "1.1.1.1");
    return { wallet: kp.publicKey.toBase58(), given: asks.submit({ message, signature: sign(kp, message) }, "1.1.1.1") };
  };
  return { asks, ask, file, entries, noted, events, said };
}

test("a signed question joins the line, the log, the feed and its wallet's profile", (t) => {
  const { asks, ask, file, entries, noted, events } = opened(t);
  ask("ben");
  const { wallet, given } = ask();
  assert.deepEqual(given, { ok: true, id: given.id, to: "lily", ahead: 1 });
  assert.deepEqual(asks.info(), { max: 100, waiting: 2 });
  assert.deepEqual(events[1], { type: "ask", id: given.id, to: "lily", by: wallet, text: "What is it?", waiting: 2 });
  assert.deepEqual(noted[1], { type: "asked", id: given.id, wallet, to: "lily", text: "What is it?" });
  assert.deepEqual(Object.keys(entries()[1]), ["at", "type", "id", "wallet", "to", "text", "chain", "message", "signature"]);
  assert.deepEqual(check(fs.readFileSync(file, "utf8")), { problems: [], lines: 2, questions: 2, wallets: 2, answered: 0 });
});

test("an answered question leaves the line, and the log says who answered and where", (t) => {
  const { asks, ask, entries, noted } = opened(t);
  const { wallet, given } = ask();
  asks.answered(found(asks.pick(["lily"])), { n: 9, who: "lily", line: "A kite!", promptTx: "tx", slots: [3, 4] });
  const { at, ...entry } = entries()[1];
  assert.deepEqual(entry, { type: "answered", id: given.id, wallet, n: 9, who: "lily", line: "A kite!", promptTx: "tx", slots: [3, 4], chain: CHAIN });
  assert.deepEqual(noted[1], { type: "answered", id: given.id, wallet, n: 9, line: "A kite!" });
  assert.equal(asks.pick(["lily"]), null);
});

test("a question that got no line has one more turn, then it is let go and logged", (t) => {
  const { asks, ask, entries } = opened(t);
  const { wallet, given } = ask();
  assert.equal(asks.passed(found(asks.pick(["lily"])), 5), true);
  assert.equal(entries().length, 1);
  assert.equal(asks.passed(found(asks.pick(["lily"])), 6), false);
  const { at, ...entry } = entries()[1];
  assert.deepEqual(entry, { type: "unanswered", id: given.id, wallet, n: 6 });
  assert.equal(asks.info().waiting, 0);
});

test("questions that waited come back after a restart, and a new chain takes only its own", (t) => {
  const first = opened(t);
  const { given } = first.ask();
  const saved = JSON.parse(JSON.stringify(first.asks));
  assert.equal(opened(t, { saved }).asks.pick(["lily"])?.id, given.id);
  const { asks } = opened(t);
  asks.reset("978xckFSj6EpdZwoG6Nr4y129MsqnTL9bGxCR9mubPfM");
  const { sign: message } = asks.prepare({ wallet: Keypair.generate().publicKey.toBase58(), to: "lily", text: "What is it?" }, "1.1.1.1");
  assert.match(message, /\nChain: 978xckFSj6EpdZwoG6Nr4y129MsqnTL9bGxCR9mubPfM\n/);
});

test("a log that can't be written is said, and the question is still taken", (t) => {
  const { file } = opened(t);
  fs.mkdirSync(file, { recursive: true });
  const { ask, said } = opened(t, { file });
  assert.equal(ask().given.ok, true);
  assert.match(said[0] ?? "", /^couldn't add to .*asks\.jsonl: /);
  assert.equal(opened(t, { file: null }).ask().given.ok, true);
});
