import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { ed25519 } from "@noble/curves/ed25519";
import { PublicKey } from "@solana/web3.js";
import { openPicks, sheetId } from "../index.ts";
import type { LoggedSheet, OpenPicks, SavedPicks, SignedSheet, StoryEntry, SubmitInput } from "../index.ts";
import { PickError } from "../refusals.ts";

type Opening = { lines?: number; saved?: unknown; entries?: ({ type: "picks" } & SignedSheet)[]; full?: boolean };
type Reader = { wallet: string; sign: (text: string) => string };

const NOON = Date.parse("2026-12-06T12:00:00.000Z");
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const CHAIN = "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B";
const OTHER_CHAIN = "2KW2XRd9kwqet15Aha2oK3tYvd3nWbTFH1MBiRAv1BE1";
const FIRST_SHEET = "a6e5d7e8574c14b6ba1a04ffed75b385b4bd58e603cd8e30157ebaac4f307eb4";
const TEXT = `Neuron Network: my picks on the live story

Line 1: good
Line 2: not good
Line 3: not sure
Line 4: good
Line 5: not good
Line 6: not sure
Line 7: good
Line 8: not good
Line 9: not sure
Line 10: good
Sheet: a6e5d7e8574c14b6ba1a04ffed75b385b4bd58e603cd8e30157ebaac4f307eb4

Wallet: GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB
Chain: 2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B
Time: 2026-12-06T12:00:00.000Z

Signing this costs nothing and moves no funds. Your picks and wallet address are public.`;
const MIXED = ["good", "not good", "not sure", "good", "not good", "not sure", "good", "not good", "not sure", "good"];
const UNSURE = Array(10).fill("not sure");

const WALLET = { code: "wallet", status: 400, message: "That isn't a Solana wallet address.", retryIn: undefined };
const RATE = { code: "rate", status: 429, message: "That's a lot of new lines from one place. Try again in a few minutes.", retryIn: undefined };
const FULL = { code: "full", status: 429, message: "A lot of people are reading lines right now. Try again in a few minutes.", retryIn: undefined };
const NONE = { code: "none", status: 409, message: "There aren't ten new lines for you yet. Try again in a little while.", retryIn: undefined };
const SHEET = { code: "sheet", status: 409, message: "Those lines have timed out. Start again with ten new ones.", retryIn: undefined };
const PICKS = { code: "picks", status: 400, message: "That isn't a set of picks this page made. Send it again.", retryIn: undefined };
const EMPTY = { code: "empty", status: 400, message: "Mark at least one line good or not good before you send.", retryIn: undefined };
const MESSAGE = { code: "message", status: 400, message: "That isn't a set of picks this page made. Send it again.", retryIn: undefined };
const OTHER = { code: "chain", status: 400, message: "Those picks were signed for another chain. Start again.", retryIn: undefined };
const STALE = { code: "stale", status: 400, message: "That took too long to sign. Send it again.", retryIn: undefined };
const SIGNATURE = { code: "signature", status: 400, message: "The signature doesn't match the wallet.", retryIn: undefined };
const AGAIN = { code: "again", status: 400, message: "Those picks were already sent.", retryIn: undefined };
const DOWN = { code: "down", status: 503, message: "Your picks couldn't be saved just now. Send them again in a minute.", retryIn: undefined };
const day = (when: string, retryIn: number) => ({ code: "day", status: 429, message: `You've read a lot of lines today. You can read more in ${when}.`, retryIn });

const hashOf = (n: number) => crypto.createHash("sha256").update(`entry ${n}`).digest("hex");
const lineOf = (n: number): StoryEntry => ({ type: "line", n, chapter: 1, who: "lily", kind: "speech", question: "What now?", line: `Line ${n}.`, raw: `Line ${n}.` });
const refusal = (step: () => unknown) => {
  try {
    step();
  } catch (error) {
    assert.ok(error instanceof PickError);
    const { code, status, message, retryIn } = error;
    return { code, status, message, retryIn };
  }
  return null;
};

function reader(seed: number): Reader {
  const key = crypto.createHash("sha256").update(`reader ${seed}`).digest();
  return holder(new Uint8Array(key));
}
function holder(key: Uint8Array): Reader {
  const wallet = new PublicKey(ed25519.getPublicKey(key)).toBase58();
  return { wallet, sign: (text: string) => Buffer.from(ed25519.sign(Buffer.from(text), key)).toString("base64") };
}
const LILY = holder(new Uint8Array(32).fill(7));
const BEN = holder(new Uint8Array(32).fill(8));

function opened(t: TestContext, { lines = 40, saved = null, entries = [], full = false }: Opening = {}) {
  t.mock.timers.reset();
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  t.mock.method(Math, "random", () => 0);
  const disk = { full };
  const picks = openPicks({
    log: { add: (entry) => !disk.full && entries.push(entry) > 0, info: () => ({ bytes: 0, head: null }) },
    logged: (add) => ([...entries] as LoggedSheet[]).forEach(add),
    story: (add) => {
      for (let n = 1; n <= lines; n++) add(lineOf(n), hashOf(n));
    },
    cast: [{ id: "lily", name: "Lily" }],
    chain: CHAIN,
    saved: saved as SavedPicks | null,
    onTaken: () => {},
  });
  return { picks, entries, disk, at: (ms: number) => t.mock.timers.setTime(NOON + ms) };
}

function asked(picks: OpenPicks, who: Reader, marks = MIXED, client = "a") {
  const { sheet } = picks.deal({ wallet: who.wallet }, client);
  return picks.prepare({ wallet: who.wallet, sheet, picks: marks }).sign;
}
function signed(picks: OpenPicks, who: Reader, marks = MIXED, client = "a") {
  const message = asked(picks, who, marks, client);
  return { message, signature: who.sign(message) };
}
const resigned = (who: Reader, message: string) => ({ message, signature: who.sign(message) });

test("the wallet is asked to sign exactly this text", (t) => {
  const { picks } = opened(t);
  assert.equal(asked(picks, LILY), TEXT);
});

test("a signed sheet is one entry of the log, with these fields in this order", (t) => {
  const { picks, entries, at } = opened(t);
  picks.deal({ wallet: LILY.wallet }, "a");
  at(MINUTE);
  const body = signed(picks, LILY);
  const answer = picks.submit(body);
  const id = crypto.createHash("sha256").update(body.signature).digest("base64url").slice(0, 12);
  assert.equal(JSON.stringify(answer), `{"ok":true,"id":"${id}","size":10,"sheets":1,"picks":7,"wallets":1}`);
  assert.equal(entries.length, 1);
  const lines = MIXED.map((pick, i) => `{"n":${i + 1},"entry":"${hashOf(i + 1)}","pick":"${pick}"}`).join(",");
  const message = JSON.stringify(TEXT.replace("T12:00:00.000Z", "T12:01:00.000Z"));
  assert.equal(
    JSON.stringify(entries[0]),
    `{"type":"picks","id":"${id}","wallet":"${LILY.wallet}","chain":"${CHAIN}","sheet":"${FIRST_SHEET}","dealt":"2026-12-06T12:00:00.000Z","lines":[${lines}],"message":${message},"signature":"${body.signature}"}`,
  );
});

const savedSheet = { id: FIRST_SHEET, wallet: LILY.wallet, lines: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(hashOf), ns: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], dealt: NOON };

test("the sheets still out are saved with these fields in this order, and a timed-out one isn't", (t) => {
  const { picks, at } = opened(t);
  picks.deal({ wallet: LILY.wallet }, "a");
  assert.equal(JSON.stringify(picks), JSON.stringify({ open: [savedSheet] }));
  at(30 * MINUTE - 1);
  assert.equal(picks.toJSON().open.length, 1);
  at(30 * MINUTE);
  assert.equal(JSON.stringify(picks), '{"open":[]}');
});

test("a sheet saved by an earlier run can still be signed and sent", (t) => {
  const { picks } = opened(t, { saved: JSON.parse(JSON.stringify({ open: [savedSheet] })) });
  assert.equal(JSON.stringify(picks), JSON.stringify({ open: [savedSheet] }));
  const { sign } = picks.prepare({ wallet: LILY.wallet, sheet: FIRST_SHEET, picks: MIXED });
  assert.equal(sign, TEXT);
  assert.equal(picks.submit(resigned(LILY, sign)).ok, true);
});

test("a sheet sent just before the server stopped isn't dealt or taken again, so its picks count once", (t) => {
  const before = opened(t);
  before.picks.deal({ wallet: LILY.wallet }, "a");
  const saved = JSON.parse(JSON.stringify(before.picks));
  before.picks.submit(signed(before.picks, LILY));

  const { picks, entries, at } = opened(t, { saved, entries: before.entries });
  at(MINUTE);

  assert.deepEqual(refusal(() => picks.submit(resigned(LILY, TEXT.replace("T12:00:00.000Z", "T12:01:00.000Z")))), SHEET);
  assert.deepEqual(picks.deal({ wallet: LILY.wallet }, "a").lines.map(({ n }) => n), [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
  assert.deepEqual([entries.length, picks.info().sheets, picks.info().picks], [1, 1, 7]);
});

test("a saved sheet can still be sent when only another reader has sent the same ten lines", (t) => {
  const before = opened(t);
  before.picks.deal({ wallet: BEN.wallet }, "b");
  before.picks.submit(signed(before.picks, LILY));

  const { picks } = opened(t, { saved: JSON.parse(JSON.stringify(before.picks)), entries: before.entries });

  const { sign } = picks.prepare({ wallet: BEN.wallet, sheet: FIRST_SHEET, picks: MIXED });
  assert.equal(picks.submit(resigned(BEN, sign)).sheets, 2);
});

test("a saved sheet is dropped when a line of it is gone or it isn't the sheet it says", (t) => {
  const dropped: [string, unknown][] = [
    ["nothing saved", undefined],
    ["a run that saved no sheets", {}],
    ["no sheet", { open: [null] }],
    ["a sheet with no lines", { open: [{ ...savedSheet, lines: undefined }] }],
    ["nine lines", { open: [{ ...savedSheet, lines: savedSheet.lines.slice(1) }] }],
    ["a line the story doesn't hold", { open: [{ ...savedSheet, id: sheetId([hashOf(99), ...savedSheet.lines.slice(1)]), lines: [hashOf(99), ...savedSheet.lines.slice(1)] }] }],
    ["another sheet's name", { open: [{ ...savedSheet, id: "0".repeat(64) }] }],
  ];
  for (const [name, saved] of dropped) assert.equal(JSON.stringify(opened(t, { saved }).picks), '{"open":[]}', name);
});

test("a wallet that isn't one is refused before anything else", (t) => {
  const { picks } = opened(t, { lines: 0 });
  for (const wallet of [undefined, null, 5, {}, "", "not a wallet", `${LILY.wallet}1`]) {
    assert.deepEqual(refusal(() => picks.deal({ wallet }, "a")), WALLET);
    assert.deepEqual(refusal(() => picks.prepare({ wallet, sheet: "x", picks: "x" })), WALLET);
  }
});

test("a deal is refused for the day first, then the place, then the crowd, then the story", (t) => {
  const { picks, at } = opened(t, { lines: 200 });
  for (let i = 0; i < 20; i++) picks.submit(signed(picks, LILY, MIXED, `place ${i}`));
  for (let i = 0; i < 12; i++) picks.deal({ wallet: reader(i).wallet }, "busy");
  for (let i = 12; i < 500; i++) picks.deal({ wallet: reader(i).wallet }, `place ${i}`);

  assert.deepEqual(refusal(() => picks.deal({ wallet: LILY.wallet }, "busy")), day("24 hours", 86_400));
  assert.deepEqual(refusal(() => picks.deal({ wallet: BEN.wallet }, "busy")), RATE);
  picks.reset(CHAIN);
  assert.deepEqual(refusal(() => picks.deal({ wallet: BEN.wallet }, "busy")), RATE);
  assert.deepEqual(refusal(() => picks.deal({ wallet: BEN.wallet }, "quiet")), NONE);
  at(23 * HOUR);
  assert.deepEqual(refusal(() => picks.deal({ wallet: LILY.wallet }, "a")), day("an hour", 3600));
  at(23 * HOUR - SECOND);
  assert.deepEqual(refusal(() => picks.deal({ wallet: LILY.wallet }, "a")), day("2 hours", 3601));
});

test("a crowded server says so even when the story has too few lines left", (t) => {
  const { picks } = opened(t, { lines: 10 });
  for (let i = 0; i < 500; i++) picks.deal({ wallet: reader(i).wallet }, `place ${i}`);
  picks.submit(signed(picks, reader(0), Array(10).fill("good"), "x"));
  picks.deal({ wallet: BEN.wallet }, "x");
  assert.deepEqual(refusal(() => picks.deal({ wallet: reader(0).wallet }, "y")), FULL);
});

test("a reader with a sheet out gets the same ten at no cost, whatever the limits say", (t) => {
  const { picks } = opened(t);
  const first = picks.deal({ wallet: LILY.wallet }, "busy");
  for (let i = 0; i < 11; i++) picks.deal({ wallet: reader(i).wallet }, "busy");
  assert.deepEqual(refusal(() => picks.deal({ wallet: BEN.wallet }, "busy")), RATE);
  assert.deepEqual(picks.deal({ wallet: LILY.wallet }, "busy"), first);
});

test("asking again for an open sheet uses up none of the place's twelve", (t) => {
  const { picks } = opened(t);
  for (let i = 0; i < 5; i++) picks.deal({ wallet: LILY.wallet }, "busy");
  for (let i = 0; i < 11; i++) assert.equal(picks.deal({ wallet: reader(i).wallet }, "busy").lines.length, 10);
});

test("a sheet can be signed and sent until thirty minutes after it was dealt, as its expiry says", (t) => {
  const { picks, at } = opened(t);
  const { sheet, expires } = picks.deal({ wallet: LILY.wallet }, "a");
  const prepared = () => picks.prepare({ wallet: LILY.wallet, sheet, picks: MIXED });
  assert.equal(expires, "2026-12-06T12:30:00.000Z");
  at(30 * MINUTE - 1);
  const last = resigned(LILY, prepared().sign);
  at(30 * MINUTE);
  assert.deepEqual(refusal(() => picks.submit(last)), SHEET);
  assert.deepEqual(refusal(prepared), SHEET);
  assert.equal(picks.deal({ wallet: LILY.wallet }, "a").expires, "2026-12-06T13:00:00.000Z");
});

test("a sheet can't be signed or sent once the story has moved past one of its lines", (t) => {
  const { picks } = opened(t);
  const { sheet } = picks.deal({ wallet: LILY.wallet }, "a");
  const prepared = () => picks.prepare({ wallet: LILY.wallet, sheet, picks: MIXED });
  for (let n = 41; n <= 3000; n++) picks.addLine(lineOf(n), hashOf(n));
  const body = resigned(LILY, prepared().sign);
  picks.addLine(lineOf(3001), hashOf(3001));
  assert.deepEqual(refusal(() => picks.submit(body)), SHEET);
  assert.deepEqual(refusal(prepared), SHEET);
});

test("picks sent just before a restart can't be sent again, however long the log is", (t) => {
  const before = opened(t);
  const body = signed(before.picks, LILY);
  before.picks.submit(body);
  const [newest] = before.entries;
  assert.ok(newest);
  const older = Array.from({ length: 20_000 }, (_, i) => ({ ...newest, at: "2026-12-01T00:00:00.000Z", signature: `older ${i}` }));
  const { picks } = opened(t, { entries: [...older, { ...newest, at: "2026-12-06T12:00:00.000Z" }] });
  assert.deepEqual(refusal(() => picks.submit(body)), AGAIN);
});

test("picks are refused for the sheet first, then for what they are, then for marking nothing", (t) => {
  const { picks } = opened(t);
  const { sheet } = picks.deal({ wallet: LILY.wallet }, "a");
  const prepared = (marks: unknown, of: string | null = sheet) => refusal(() => picks.prepare({ wallet: LILY.wallet, sheet: of, picks: marks }));
  assert.deepEqual(prepared("great", "another"), SHEET);
  assert.deepEqual(prepared(UNSURE, null), SHEET);
  for (const marks of [null, "good", {}, [], MIXED.slice(1), [...MIXED, "good"], [...MIXED.slice(1), "great"], [...UNSURE.slice(1), null], [...UNSURE.slice(1), ["good"]]]) assert.deepEqual(prepared(marks), PICKS);
  assert.deepEqual(prepared(UNSURE), EMPTY);
  assert.equal(prepared([...UNSURE.slice(1), "not good"]), null);
});

test("signed picks are refused for the text, the chain, the time, the signature, a repeat, the sheet, then for marking nothing", (t) => {
  const { picks, at } = opened(t);
  const sent = signed(picks, LILY);
  const old = "T11:54:59.999Z";
  const onChain = sent.message.replace(CHAIN, OTHER_CHAIN);
  const sending = (body: SubmitInput) => refusal(() => picks.submit(body));

  assert.deepEqual(sending({ message: `${onChain} `, signature: "x" }), MESSAGE);
  assert.deepEqual(sending({ message: undefined, signature: sent.signature }), MESSAGE);
  assert.deepEqual(sending({ message: onChain.replace("T12:00:00.000Z", old), signature: "x" }), OTHER);
  assert.deepEqual(sending({ message: sent.message.replace("T12:00:00.000Z", old), signature: "x" }), STALE);
  assert.deepEqual(sending({ message: sent.message.replace("2026-12-06", "2026-13-06"), signature: "x" }), STALE);
  for (const signature of [undefined, null, 5, "", "x", BEN.sign(sent.message)]) assert.deepEqual(sending({ ...sent, signature }), SIGNATURE);

  assert.equal(picks.submit(sent).ok, true);
  assert.deepEqual(sending({ ...sent, signature: BEN.sign(sent.message) }), SIGNATURE);
  assert.deepEqual(sending(sent), AGAIN);
  at(1);
  const never = sent.message.replace(/: (?:not )?good/g, ": not sure");
  assert.deepEqual(sending(resigned(LILY, never)), SHEET);

  const next = asked(picks, LILY);
  assert.deepEqual(sending(resigned(LILY, next.replace("Line 11:", "Line 12:"))), SHEET);
  assert.deepEqual(sending(resigned(LILY, next.replace(/Sheet: .*/, `Sheet: ${FIRST_SHEET}`))), SHEET);
  assert.deepEqual(sending(resigned(LILY, next.replace(/: (?:not )?good/g, ": not sure"))), EMPTY);
  assert.equal(sending(resigned(LILY, next)), null);
});

test("a log that can't be written to is the last thing that stops picks", (t) => {
  const { picks, disk } = opened(t);
  const body = signed(picks, LILY);
  disk.full = true;
  assert.deepEqual(refusal(() => picks.submit({ ...body, signature: "x" })), SIGNATURE);
  assert.deepEqual(refusal(() => picks.submit(body)), DOWN);
  assert.deepEqual(refusal(() => picks.submit(body)), DOWN);
  disk.full = false;
  assert.equal(picks.submit(body).ok, true);
});
