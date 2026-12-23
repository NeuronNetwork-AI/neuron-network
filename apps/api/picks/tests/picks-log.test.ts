import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { openPicks, sheetId } from "../index.ts";
import type { LoggedSheet, OpenPicks, PickErrorCode, PicksSources, SignedSheet, StoryLine } from "../index.ts";
import { PickError } from "../refusals.ts";
import { AppendLog, eachEntry } from "../../append-log/index.ts";

type Opening = Partial<PicksSources> & { lines?: number; entries?: ({ type: "picks" } & SignedSheet)[] };
type Reader = { wallet: string; sign: (text: string) => string };

const MINUTE = 60_000;
const CHAIN = "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B";
const CAST = [{ id: "lily", name: "Lily" }];
const hashOf = (n: number) => crypto.createHash("sha256").update(`entry ${n}`).digest("hex");
const lineOf = (n: number) => ({ type: "line", n, chapter: 1, who: "lily", line: `Line ${n}.`, raw: `Line ${n}.` }) as StoryLine;
const reader = (): Reader => {
  const key = Keypair.generate();
  return { wallet: key.publicKey.toBase58(), sign: (text) => Buffer.from(ed25519.sign(Buffer.from(text), key.secretKey.slice(0, 32))).toString("base64") };
};
const code = (expected: PickErrorCode, status: number) => (e: unknown): e is PickError => e instanceof PickError && e.code === expected && e.status === status;

function opened(t: TestContext, { lines = 40, entries = [], ...deps }: Opening = {}) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-06T12:00:00.000Z") });
  t.mock.method(Math, "random", () => 0);
  const disk = { full: false };
  const noted: Parameters<PicksSources["onTaken"]>[] = [];
  const asked: { tail?: number } = {};
  const picks = openPicks({
    log: { add: (entry) => !disk.full && entries.push(entry) > 0, info: () => ({ bytes: entries.length, head: "h" }) },
    logged: (add) => ([...entries] as LoggedSheet[]).forEach(add),
    story: (add, tail) => {
      asked.tail = tail;
      for (let n = 1; n <= lines; n++) add(lineOf(n), hashOf(n));
    },
    cast: CAST,
    chain: CHAIN,
    saved: null,
    onTaken: (...taken) => noted.push(taken),
    ...deps,
  });
  return { picks, entries, disk, noted, asked };
}

function signed(picks: OpenPicks, who: Reader, client = "a") {
  const dealt = picks.deal({ wallet: who.wallet }, client);
  const { sign } = picks.prepare({ wallet: who.wallet, sheet: dealt.sheet, picks: dealt.lines.map(() => "good") });
  return { message: sign, signature: who.sign(sign) };
}

test("a signed sheet goes into the log, is counted, and is passed on for the reader's profile", (t) => {
  const { picks, entries, noted } = opened(t);
  const who = reader();
  const body = signed(picks, who);
  const answer = picks.submit(body);
  assert.deepEqual(answer, { ok: true, id: answer.id, size: 10, sheets: 1, picks: 10, wallets: 1 });
  assert.match(answer.id, /^[\w-]{12}$/);
  assert.equal(entries.length, 1);
  const [entry] = entries;
  assert.deepEqual([entry?.type, entry?.id, entry?.wallet, entry?.message, entry?.signature], ["picks", answer.id, who.wallet, body.message, body.signature]);
  assert.deepEqual(noted, [[who.wallet, entry?.lines]]);
  assert.deepEqual(picks.record(), { bytes: 1, head: "h" });
});

test("a sheet the log couldn't keep isn't counted, and the same signature can be sent again", (t) => {
  const { picks, disk, noted } = opened(t);
  const body = signed(picks, reader());
  disk.full = true;
  assert.throws(() => picks.submit(body), (e) => code("down", 503)(e) && e.message === "Your picks couldn't be saved just now. Send them again in a minute.");
  assert.deepEqual([picks.info().sheets, noted], [0, []]);
  disk.full = false;
  assert.equal(picks.submit(body).sheets, 1);
});

test("after a restart the log's picks count, its readers get other lines, and an open sheet carries on", (t) => {
  const before = opened(t);
  const [sent, halfway] = [reader(), reader()];
  before.picks.submit(signed(before.picks, sent));
  const open = before.picks.deal({ wallet: halfway.wallet }, "a");
  const saved = JSON.parse(JSON.stringify(before.picks)).open;
  t.mock.timers.reset();
  t.mock.restoreAll();
  const { picks } = opened(t, { entries: before.entries, saved: { open: saved } });
  assert.deepEqual(picks.info(), { size: 10, sheets: 1, picks: 10, wallets: 1 });
  assert.deepEqual(picks.deal({ wallet: sent.wallet }, "a").lines.map((l) => l.n), [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
  assert.equal(picks.toJSON().open.length, 2);
  assert.equal(picks.toJSON().open[0]?.id, open.sheet);
});

test("after a restart a real log still holds a reader's day, and picks from another chain mark no line here", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "picks-log-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const log = new AppendLog(path.join(dir, "picks.jsonl"));
  const before = opened(t, { lines: 200, log });
  const [busy, moved] = [reader(), reader()];
  for (let i = 0; i < 20; i++) before.picks.submit(signed(before.picks, busy, `place ${i}`));
  eachEntry<LoggedSheet>(log.file, (entry) => { if (entry.lines[0]?.n === 1) log.add({ ...entry, chain: busy.wallet, wallet: moved.wallet, signature: "other" }); });
  t.mock.timers.reset();
  const { picks } = opened(t, { lines: 200, log, logged: (add) => eachEntry(log.file, add) });
  assert.deepEqual(picks.info(), { size: 10, sheets: 21, picks: 210, wallets: 2 });
  assert.throws(() => picks.deal({ wallet: busy.wallet }, "a"), code("day", 429));
  assert.equal(picks.deal({ wallet: moved.wallet }, "a").lines[0]?.n, 1);
});

test("a line the story just wrote can be dealt, and a new chain leaves none of the old ones", (t) => {
  const { picks } = opened(t, { lines: 9 });
  const { wallet } = reader();
  assert.throws(() => picks.deal({ wallet }, "a"), code("none", 409));
  picks.addLine(lineOf(10), hashOf(10));
  assert.equal(picks.deal({ wallet }, "a").sheet, sheetId([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(hashOf)));
  picks.reset(wallet);
  assert.throws(() => picks.deal({ wallet }, "a"), code("none", 409));
  for (let n = 11; n <= 20; n++) picks.addLine(lineOf(n), hashOf(n));
  const dealt = picks.deal({ wallet }, "a");
  assert.match(picks.prepare({ wallet, sheet: dealt.sheet, picks: dealt.lines.map(() => "good") }).sign, new RegExp(`\nChain: ${wallet}\n`));
});

test("the newest 3,000 lines are read from the story, and the oldest 300 of them aren't dealt", (t) => {
  const { picks, asked } = opened(t, { lines: 3005 });
  assert.equal(asked.tail, 6_144_000);
  const { lines } = picks.deal({ wallet: reader().wallet }, "a");
  assert.deepEqual([lines[0]?.n, lines[0]?.before.length], [306, 4]);
});

test("one place gets twelve new sheets every ten minutes", (t) => {
  const { picks } = opened(t);
  for (let i = 0; i < 12; i++) picks.deal({ wallet: reader().wallet }, "a");
  assert.throws(() => picks.deal({ wallet: reader().wallet }, "a"), code("rate", 429));
  assert.equal(picks.deal({ wallet: reader().wallet }, "b").lines.length, 10);
  t.mock.timers.tick(10 * MINUTE);
  assert.equal(picks.deal({ wallet: reader().wallet }, "a").lines.length, 10);
});

test("a wallet sends twenty sheets in a day", (t) => {
  const { picks } = opened(t, { lines: 300 });
  const who = reader();
  for (let i = 0; i < 20; i++) picks.submit(signed(picks, who, `place ${i}`));
  assert.throws(() => picks.deal({ wallet: who.wallet }, "b"), (e) => code("day", 429)(e) && e.retryIn === 86_400);
  t.mock.timers.tick(24 * 60 * MINUTE);
  assert.equal(picks.deal({ wallet: who.wallet }, "b").lines.length, 10);
});

test("five hundred sheets can be out at once, each for thirty minutes", (t) => {
  const { picks } = opened(t);
  for (let i = 0; i < 500; i++) picks.deal({ wallet: reader().wallet }, `place ${i}`);
  assert.throws(() => picks.deal({ wallet: reader().wallet }, "b"), code("full", 429));
  t.mock.timers.tick(30 * MINUTE - 1);
  assert.throws(() => picks.deal({ wallet: reader().wallet }, "b"), code("full", 429));
  t.mock.timers.tick(1);
  assert.equal(picks.deal({ wallet: reader().wallet }, "b").lines.length, 10);
});

test("a signature is taken up to five minutes old, or a minute ahead of our clock", (t) => {
  const { picks } = opened(t);
  const at = Date.now();
  const body = signed(picks, reader());
  t.mock.timers.setTime(at + 5 * MINUTE + 1);
  assert.throws(() => picks.submit(body), code("stale", 400));
  t.mock.timers.setTime(at - MINUTE - 1);
  assert.throws(() => picks.submit(body), code("stale", 400));
  t.mock.timers.setTime(at - MINUTE);
  assert.equal(picks.submit(body).ok, true);
  t.mock.timers.setTime(at);
  const onTime = signed(picks, reader());
  t.mock.timers.setTime(at + 5 * MINUTE);
  assert.equal(picks.submit(onTime).ok, true);
});
