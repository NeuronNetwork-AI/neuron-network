import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { buildMessage, parseMessage, sheetId } from "../message.ts";

const CHAIN = "2EKBd5zB4VccjiUxMUYw3DAKLzADKifPR1kRiLWmFm6B";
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
const WALLET = "GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB";
const hashOf = (n: number) => crypto.createHash("sha256").update(`entry ${n}`).digest("hex");

test("a sheet is named by the sha256 of its lines' hashes, joined by newlines in the order dealt", () => {
  const hashes = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(hashOf);
  assert.equal(sheetId(hashes), FIRST_SHEET);
  assert.notEqual(sheetId([...hashes].reverse()), FIRST_SHEET);
});

test("a message made here reads back as what it says", () => {
  assert.deepEqual(parseMessage(TEXT), {
    picks: MIXED.map((pick, i) => ({ n: i + 1, pick })),
    sheet: FIRST_SHEET,
    wallet: WALLET,
    chain: CHAIN,
    time: "2026-12-06T12:00:00.000Z",
  });
});

test("a text written any other way isn't a set of picks", () => {
  const others: [string, unknown][] = [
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
    ["a wallet with a character addresses never have", TEXT.replace(WALLET, `0${WALLET.slice(1)}`)],
    ["a time without milliseconds", TEXT.replace("12:00:00.000Z", "12:00:00Z")],
    ["another promise about money", TEXT.replace("moves no funds", "moves all funds")],
    ["a dot that is another character", TEXT.replace("no funds.", "no funds!")],
  ];
  for (const [name, text] of others) assert.equal(parseMessage(text), null, name);
  assert.equal(parseMessage(TEXT.replace("Line 1:", "Line 123456789012:"))?.picks[0]?.n, 123456789012);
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

test("any ten picks read back as they were written", () => {
  for (let i = 0; i < 500; i++) {
    const picks = Array.from({ length: 10 }, (_, k) => {
      const pick = (["good", "not good", "not sure"] as const)[(i + k * i) % 3];
      assert.ok(pick);
      return { n: (i * 7919 + k * 104729 * i) % 1e12, pick };
    });
    const said = { picks, sheet: hashOf(i), wallet: WALLET, chain: CHAIN, time: new Date(i * 86_399_999_977).toISOString() };
    assert.deepEqual(parseMessage(buildMessage(said)), said);
  }
});
