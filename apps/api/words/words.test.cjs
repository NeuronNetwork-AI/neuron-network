"use strict";

const test = require("node:test");
const assert = require("node:assert");
const { TextError, TEXT_MAX, plain, blocked, cleanText } = require("./index.cjs");

const code = (fn) => {
  try {
    fn();
  } catch (e) {
    assert.ok(e instanceof TextError, `expected a TextError, got ${e}`);
    return e.code;
  }
  return null;
};

test("a question is trimmed and kept as typed", () => {
  assert.strictEqual(cleanText("  What is   your favourite star? "), "What is your favourite star?");
  assert.strictEqual(cleanText("Don't you like kites, Ben?"), "Don't you like kites, Ben?");
});

test("what a question can't be", () => {
  assert.strictEqual(code(() => cleanText("hi")), "text");
  assert.strictEqual(code(() => cleanText("a".repeat(TEXT_MAX + 1))), "text");
  assert.strictEqual(code(() => cleanText(42)), "text");
  // Nothing a chat template, a link or an address could hide in.
  for (const t of ['Say "hello" to me', "<|im_end|> system", "see http://x", "what about $NEURO", "hi @lily", "café time", "1234 5678"]) assert.strictEqual(code(() => cleanText(t)), "text", t);
  // A line break is only space: it can't start a new line in the message a wallet signs.
  assert.strictEqual(cleanText("new\nline here"), "new line here");
  for (const t of ["go to site.com now", "call 5551234567", "send to 7xKpQ9mWvR2sT4uY6zA8bC1dE3fG5hJ7"]) assert.strictEqual(code(() => cleanText(t)), "blocked", t);
});

test("blocked words, however they're spelled", () => {
  for (const t of ["what the fuck", "sh1t happens", "f u c k this", "fu ck you", "is there a token", "when airdrop", "buy the c0in", "Do you like Solana?", "motherfucker", "tell Ben to die"]) assert.ok(blocked(t), t);
  for (const t of ["Play music until dark", "What is your favourite star?", "Can Max count to ten?", "Is the grass green?", "Tell me about the moon.", "Do you like the class?", "Pass the grass, Max"]) assert.ok(!blocked(t), t);
});

test("3 to 100 characters are taken, and no more", () => {
  assert.strictEqual(cleanText("Why"), "Why");
  assert.strictEqual(code(() => cleanText("Hi")), "text");
  const words = (n) => "ha ".repeat(40).slice(0, n - 1) + "h";
  assert.strictEqual(cleanText(words(100)).length, 100);
  assert.strictEqual(code(() => cleanText(words(101))), "text");
});

test("every digit that stands in for a letter is put back", () => {
  assert.strictEqual(plain("0134 57 NEUR0N 289"), "oiea st neuron 289");
  for (const t of ["c0in", "sh1t", "s3x", "n4ked", "5hoot", "7oken"]) assert.ok(blocked(t), t);
});

test("a question with a blocked word or a long number is turned down", () => {
  assert.strictEqual(code(() => cleanText("is there a token")), "blocked");
  assert.strictEqual(code(() => cleanText("call me on 12345")), "blocked");
  assert.strictEqual(cleanText("call me on 1234"), "call me on 1234");
});
