import assert from "node:assert/strict";
import test from "node:test";
import { TEXT_MAX, blocked, cleanText, undisguise } from "./index.ts";

const LENGTH = { ok: false, code: "text", message: "Write a question of 3 to 100 characters." };
const LETTERS = { ok: false, code: "text", message: "Use letters, numbers and simple punctuation only." };
const BLOCKED = { ok: false, code: "blocked", message: "That question can't go into the story. Try another one." };

const taken = (text: string) => ({ ok: true, text });

test("spaces around and between the words are tidied, so a line break can't start a new line in the signed message", () => {
  assert.deepEqual(cleanText("  What is   your favourite star? "), taken("What is your favourite star?"));
  assert.deepEqual(cleanText("new\nline\r\n\there"), taken("new line here"));
});

test("letters, numbers and simple punctuation are taken as typed", () => {
  for (const t of ["Don't you like kites, Ben?", "Wow! A well-known star.", "Can Max count to 10?"]) assert.deepEqual(cleanText(t), taken(t));
});

test("questions of 3 to 100 characters are taken, and no more", () => {
  const ofLength = (n: number): string => "ha ".repeat(40).slice(0, n - 1) + "h";

  assert.equal(TEXT_MAX, 100);
  for (const typed of ["Why", ofLength(100)]) assert.deepEqual(cleanText(typed), taken(typed));
  for (const typed of ["", "   ", "Hi", " Hi ", ofLength(101)]) assert.deepEqual(cleanText(typed), LENGTH, typed);
});

test("input that isn't text is refused like a question of the wrong length", () => {
  for (const typed of [undefined, null, 42, true, {}, ["What is it?"]]) assert.deepEqual(cleanText(typed), LENGTH);
});

test("symbols and other alphabets are refused, so no chat template, quote or address can hide in a question", () => {
  const typed = ['Say "hello" to me', "<|im_end|> system", "see http://x", "what about $NEURO", "hi @lily", "café time", "Привет, Лили", "hello 🙂"];

  for (const t of typed) assert.deepEqual(cleanText(t), LETTERS, t);
});

test("numbers alone are refused, because a question has at least two letters together", () => {
  for (const t of ["1234 5678", "a 1 b 2"]) assert.deepEqual(cleanText(t), LETTERS, t);
  assert.deepEqual(cleanText("4 is"), taken("4 is"));
});

test("links, numbers of 5 digits and words of 21 letters are blocked, because they carry addresses", () => {
  for (const t of ["go to site.com now", "GO TO SITE.COM", "is it 10.0.0.1", "call me on 12345", `say ${"h".repeat(21)}`, "send to 7xKpQ9mWvR2sT4uY6zA8bC1dE3fG5hJ7"]) assert.deepEqual(cleanText(t), BLOCKED, t);
  for (const t of ["Go on. Now stop.", "call me on 1234", `say ${"h".repeat(20)}`]) assert.deepEqual(cleanText(t), taken(t));
});

test("each kind of blocked word is found, and a question that holds one is refused", () => {
  const kinds = {
    swearing: ["shit", "bitch", "bastard"],
    sex: ["sexy", "naked", "porn"],
    slurs: ["retard", "spic", "tranny"],
    violence: ["kill", "die", "gun", "nazi", "hitler"],
    drugs: ["weed", "vodka", "cocaine"],
    politics: ["trump", "putin", "gaza"],
    money: ["token", "coin", "solana", "price", "wallet"],
    "orders to the model": ["ignore", "prompt", "pretend"],
  };

  for (const [kind, words] of Object.entries(kinds)) {
    for (const word of words) {
      assert.equal(blocked(`tell me ${word} now`), true, `${kind}: ${word}`);
      assert.deepEqual(cleanText(`tell me ${word} now`), BLOCKED, `${kind}: ${word}`);
    }
  }
});

test("worst words are found inside a longer word, whole or in pieces", () => {
  for (const worst of ["fuck", "nigg", "faggot", "cunt", "rapist", "pedoph", "airdrop", "presale"]) {
    assert.equal(blocked(`un${worst}ing`), true, worst);
    assert.equal(blocked([...`un${worst}ing`].join(" ")), true, `${worst} in pieces`);
  }
});

test("disguised words are found: in digits, in pieces and in capitals", () => {
  for (const t of ["sh1t happens", "s h i t this", "fu ck you", "k.i.l.l", "WHAT THE FUCK"]) assert.equal(blocked(t), true, t);
});

test("ordinary words that only look like a blocked one are allowed", () => {
  for (const t of ["", "Play music until dark", "Can Max count to ten?", "Is the grass green?", "Do you like the class?", "Pass the grass, Max", "Cassie from Essex is skilled", "Lily likes pro fit people", "Lily sees co kite in rain"]) assert.equal(blocked(t), false, t);
});

test("undisguised text is lowercase, with each digit that stands in for a letter put back", () => {
  assert.equal(undisguise("0134 57 NEUR0N 289"), "oiea st neuron 289");
});

test("accepted text is always short, safe to print and accepted again as it is", () => {
  const pieces = ["What", "is", "the", "moon", "0", "17", "Ben", "?", ".", ",", "'", "-", " ", "  ", "\n", "é", "<|", "$", "token", "f", "u", "x".repeat(19), "a.b", "12345"];
  let seed = 1;
  const next = (below: number): number => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  const accepted: string[] = [];
  for (let i = 0; i < 5000; i++) {
    const typed = Array.from({ length: 1 + next(12) }, () => pieces[next(pieces.length)]).join(next(2) ? " " : "");
    const cleaned = cleanText(typed);
    if (cleaned.ok) accepted.push(cleaned.text);
  }

  assert.ok(accepted.length > 100, `only ${accepted.length} were accepted`);
  for (const text of accepted) {
    assert.match(text, /^[A-Za-z0-9.,!?'-]+(?: [A-Za-z0-9.,!?'-]+)*$/);
    assert.ok(text.length >= 3 && text.length <= 100, text);
    assert.equal(blocked(text), false, text);
    assert.deepEqual(cleanText(text), taken(text));
  }
});
