"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const { ed25519 } = require("@noble/curves/ed25519");
const { PublicKey } = require("@solana/web3.js");
const { openPicks, parseMessage, sheetId } = require("./index.ts");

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
const day = (when, retryIn) => ({ code: "day", status: 429, message: `You've read a lot of lines today. You can read more in ${when}.`, retryIn });

const hashOf = (n) => crypto.createHash("sha256").update(`entry ${n}`).digest("hex");
const lineOf = (n) => ({ type: "line", n, chapter: 1, who: "lily", kind: "speech", question: "What now?", line: `Line ${n}.`, raw: `Line ${n}.` });
const refusal = (step) => {
  try {
    step();
  } catch ({ code, status, message, retryIn }) {
    return { code, status, message, retryIn };
  }
  return null;
};

function reader(seed) {
  const key = crypto.createHash("sha256").update(`reader ${seed}`).digest();
  return holder(new Uint8Array(key));
}
function holder(key) {
  const wallet = new PublicKey(ed25519.getPublicKey(key)).toBase58();
  return { wallet, sign: (text) => Buffer.from(ed25519.sign(Buffer.from(text), key)).toString("base64") };
}
const LILY = holder(new Uint8Array(32).fill(7));
const BEN = holder(new Uint8Array(32).fill(8));

function opened(t, { lines = 40, saved = null, entries = [], full = false } = {}) {
  t.mock.timers.reset();
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  t.mock.method(Math, "random", () => 0);
  const disk = { full };
  const picks = openPicks({
    log: { add: (entry) => !disk.full && entries.push(entry) > 0, info: () => ({ bytes: 0, head: null }) },
    logged: (add) => [...entries].forEach(add),
    story: (add) => {
      for (let n = 1; n <= lines; n++) add(lineOf(n), hashOf(n));
    },
    cast: [{ id: "lily", name: "Lily" }],
    chain: CHAIN,
    saved,
    onTaken: () => {},
  });
  return { picks, entries, disk, at: (ms) => t.mock.timers.setTime(NOON + ms) };
}

function asked(picks, who, marks = MIXED, client = "a") {
  const { sheet } = picks.deal({ wallet: who.wallet }, client);
  return picks.prepare({ wallet: who.wallet, sheet, picks: marks }).sign;
}
function signed(picks, who, marks = MIXED, client = "a") {
  const message = asked(picks, who, marks, client);
  return { message, signature: who.sign(message) };
}
const resigned = (who, message) => ({ message, signature: who.sign(message) });

test("the wallet is asked to sign exactly this text", (t) => {
  const { picks } = opened(t);
  assert.equal(asked(picks, LILY), TEXT);
});

test("a sheet is named by the sha256 of its lines' hashes, joined by newlines in the order dealt", () => {
  const hashes = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(hashOf);
  assert.equal(sheetId(hashes), FIRST_SHEET);
  assert.notEqual(sheetId([...hashes].reverse()), FIRST_SHEET);
});

test("a message made here reads back as what it says", () => {
  assert.deepEqual(parseMessage(TEXT), {
    picks: MIXED.map((pick, i) => ({ n: i + 1, pick })),
    sheet: FIRST_SHEET,
    wallet: LILY.wallet,
    chain: CHAIN,
    time: "2026-12-06T12:00:00.000Z",
  });
});

test("a text written any other way isn't a set of picks", () => {
  const others = [
    ["nothing", undefined],
    ["null", null],
    ["a number", 7],
    ["a list that holds the text", [TEXT]],
    ["an empty text", ""],
    ["a newline at the end", `${TEXT}\n`],
    ["a space in front", ` ${TEXT}`],
    ["Windows line ends", TEXT.replaceAll("\n", "\r\n")],
    ["nine lines", TEXT.replace("Line 10: good\n", "")],
    ["eleven lines", TEXT.replace("Line 10: good\n", "Line 10: good\nLine 11: good\n")],
    ["a pick there is no button for", TEXT.replace("Line 1: good", "Line 1: great")],
    ["a pick in capitals", TEXT.replace("Line 1: good", "Line 1: Good")],
    ["a zero before a turn number", TEXT.replace("Line 1:", "Line 01:")],
    ["a turn number of thirteen digits", TEXT.replace("Line 1:", "Line 1234567890123:")],
    ["a sheet in capitals", TEXT.replace(FIRST_SHEET, FIRST_SHEET.toUpperCase())],
    ["a sheet cut short", TEXT.replace(FIRST_SHEET, FIRST_SHEET.slice(1))],
    ["a wallet with a character addresses never have", TEXT.replace(LILY.wallet, `0${LILY.wallet.slice(1)}`)],
    ["a time without milliseconds", TEXT.replace("12:00:00.000Z", "12:00:00Z")],
    ["another promise about money", TEXT.replace("moves no funds", "moves all funds")],
    ["a dot that is another character", TEXT.replace("no funds.", "no funds!")],
  ];
  for (const [name, text] of others) assert.equal(parseMessage(text), null, name);
  assert.equal(parseMessage(TEXT.replace("Line 1:", "Line 123456789012:")).picks[0].n, 123456789012);
});

test("changing any one character of the text changes what it says, or makes it no set of picks", () => {
  const said = JSON.stringify(parseMessage(TEXT));
  for (let i = 0; i < TEXT.length; i++) {
    for (const swap of ["0", "1", "z", " ", "\n"]) {
      if (TEXT[i] === swap) continue;
      const read = parseMessage(TEXT.slice(0, i) + swap + TEXT.slice(i + 1));
      assert.notEqual(JSON.stringify(read), said, `character ${i} as ${JSON.stringify(swap)}`);
    }
  }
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

test("a saved sheet is dropped when a line of it is gone or it isn't the sheet it says", (t) => {
  const dropped = [
    ["nothing saved", undefined],
    ["a run that saved no sheets", {}],
    ["no sheet", { open: [null] }],
    ["a sheet with no lines", { open: [{ ...savedSheet, lines: undefined }] }],
    ["nine lines", { open: [{ ...savedSheet, lines: savedSheet.lines.slice(1) }] }],
    ["a line the story doesn't hold", { open: [{ ...savedSheet, lines: [hashOf(99), ...savedSheet.lines.slice(1)] }] }],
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

test("picks are refused for the sheet first, then for what they are, then for marking nothing", (t) => {
  const { picks } = opened(t);
  const { sheet } = picks.deal({ wallet: LILY.wallet }, "a");
  const prepared = (marks, of = sheet) => refusal(() => picks.prepare({ wallet: LILY.wallet, sheet: of, picks: marks }));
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
  const sending = (body) => refusal(() => picks.submit(body));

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
