"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { wrap, wrapEvenly } = require("../wrapping.ts");

const TEN_WIDE_LETTERS = { measureText: (text) => ({ width: text.length * 10 }) };

test("words wrap between words, and inside one only if it is too wide by itself", () => {
  assert.deepEqual(wrap(TEN_WIDE_LETTERS, "one two three four five", 100), ["one two", "three four", "five"]);
  assert.deepEqual(wrap(TEN_WIDE_LETTERS, "abcdefghijklmnop", 100), ["abcdefghij", "klmnop"]);
  assert.deepEqual(wrap(TEN_WIDE_LETTERS, "hi abcdefghijklmnop", 100), ["hi abcdefg", "hijklmnop"]);
  assert.deepEqual(wrap(TEN_WIDE_LETTERS, "hi", 100), ["hi"]);
});

test("a letter wider than the line gets a line of its own, so wrapping always ends", () => {
  assert.deepEqual(wrap(TEN_WIDE_LETTERS, "abc", 5), ["a", "b", "c"]);
});

test("wrapped evenly, the lines are as many as before and closer in length", () => {
  assert.deepEqual(wrap(TEN_WIDE_LETTERS, "aaaa bbbb cccc dddd eeee f", 240), ["aaaa bbbb cccc dddd eeee", "f"]);
  assert.deepEqual(wrapEvenly(TEN_WIDE_LETTERS, "aaaa bbbb cccc dddd eeee f", 240), ["aaaa bbbb cccc", "dddd eeee f"]);
  assert.deepEqual(wrapEvenly(TEN_WIDE_LETTERS, "hi", 100), ["hi"]);
});
