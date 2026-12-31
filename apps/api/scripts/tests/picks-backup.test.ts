import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { openPicks } from "../../picks/index.ts";
import type { DealtLine, LoggedSheet, OpenPicks } from "../../picks/index.ts";
import { AppendLog, eachEntry } from "../../append-log/index.ts";
import { check } from "../picks-backup.ts";

const CHAIN = "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B";
const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const address = (key: Keypair) => key.publicKey.toBase58();
const lineEntry = (n: number) => ({ type: "line" as const, n, chapter: 1, who: "lily", kind: "speech", question: "What now?", line: `Line ${n}.`, raw: `Line ${n}.` });

function send(picks: OpenPicks, key: Keypair, marks: (line: DealtLine) => string): void {
  const wallet = address(key);
  const { sheet, lines } = picks.deal({ wallet }, "a");
  const { sign: message } = picks.prepare({ wallet, sheet, picks: lines.map(marks) });
  picks.submit({ message, signature: Buffer.from(ed25519.sign(Buffer.from(message), key.secretKey.slice(0, 32))).toString("base64") });
}

test("a copy of the log checks out, or says what's wrong with it", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "picks-copy-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const story = new AppendLog(path.join(dir, "story.jsonl"));
  const log = new AppendLog(path.join(dir, "picks.jsonl"));
  t.mock.method(Math, "random", () => 0);
  const picks = openPicks({ log, logged: () => {}, story: () => {}, cast: [], chain: CHAIN, saved: null, onTaken: () => {} });
  story.add({ type: "start", chain: 2, next: 1 });
  for (let n = 1; n <= 30; n++) {
    const whole = { chain: 2, ...lineEntry(n) };
    story.add(whole);
    assert.ok(story.head);
    picks.addLine(whole, story.head);
  }
  const [a, b] = [Keypair.generate(), Keypair.generate()];
  send(picks, a, (l) => (l.n % 2 ? "good" : "not good"));
  send(picks, b, (l) => (l.n === 1 ? "not sure" : "good"));
  const c = check(log.file, story.file);
  assert.deepStrictEqual(c.problems, []);
  assert.deepStrictEqual([c.sheets, c.wallets, c.good, c.notGood, c.notSure, c.lines, c.inStory], [2, 2, 14, 5, 1, 10, 10]);
  assert.deepStrictEqual([c.bytes, c.head], [log.info().bytes, log.info().head]);
  assert.strictEqual(check(log.file).inStory, null);
  const short = path.join(dir, "short.jsonl");
  fs.writeFileSync(short, fs.readFileSync(story.file, "utf8").split("\n").slice(0, 6).join("\n") + "\n");
  assert.deepStrictEqual([check(log.file, short).problems, check(log.file, short).inStory], [[], 5]);

  const raw = fs.readFileSync(log.file, "utf8").split("\n").filter(Boolean);
  const entryAt = (at: number): LoggedSheet => JSON.parse(raw[at] ?? "");
  const last = entryAt(1);
  const copy = path.join(dir, "copy.jsonl");
  const problems = (entry: object, storyFile = story.file) => {
    fs.writeFileSync(copy, `${raw[0]}\n${JSON.stringify(entry)}\n`);
    return check(copy, storyFile).problems;
  };
  assert.deepStrictEqual(problems(last), []);
  const flipped = { ...last, lines: last.lines.map((l, i) => (i === 3 ? { ...l, pick: "not good" } : l)) };
  assert.deepStrictEqual(problems(flipped), ["entry 2: the message doesn't say what the entry says"]);
  assert.deepStrictEqual(problems({ ...last, wallet: address(a) }), ["entry 2: the message doesn't say what the entry says"]);
  const moved = { ...last, lines: last.lines.map((l, i) => (i === 3 ? { ...l, entry: sha256("another line") } : l)) };
  assert.deepStrictEqual(problems(moved), ["entry 2: the lines aren't the sheet the wallet signed"]);
  assert.deepStrictEqual(problems({ ...last, signature: entryAt(0).signature }), [`entry 2: the signature isn't ${address(b)}'s`]);
  fs.writeFileSync(copy, `${JSON.stringify({ ...entryAt(0), dealt: "2020-01-01T00:00:00.000Z" })}\n${raw[1]}\n`);
  assert.deepStrictEqual(check(copy, story.file).problems, ["entry 2 doesn't follow the entry before it"]);
  const other = new AppendLog(path.join(dir, "other.jsonl"));
  other.add({ type: "start", chain: 2, next: 1 });
  eachEntry(story.file, (e) => { if (e.type === "line") other.add({ type: e.type, chain: e.chain, n: e.n, chapter: e.chapter, who: e.who, kind: e.kind, question: e.question, line: e.line, raw: e.raw }); });
  assert.strictEqual(check(log.file, other.file).inStory, 0);
});
