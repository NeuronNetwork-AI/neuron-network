"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { KeptAnswers } = require("../kept-answers.ts");

const MB = 1024 * 1024;
const FOREVER = Infinity;
const sized = (key, size) => "x".repeat(size - key.length);

function keeping() {
  const clock = { t: 0 };
  return { clock, kept: new KeptAnswers(() => clock.t) };
}

test("an answer is given back until its time is up, and not at that moment", () => {
  const { clock, kept } = keeping();
  kept.keep("a", "1", 1000);

  clock.t = 999;
  assert.deepEqual([kept.has("a"), kept.get("a")], [true, "1"]);
  clock.t = 1000;
  assert.deepEqual([kept.has("a"), kept.get("a"), kept.size], [false, null, 0]);
});

test("an answer of 2 MB is kept, and one character more is not", () => {
  const { kept } = keeping();

  kept.keep("fits", sized("fits", 2 * MB), FOREVER);
  kept.keep("over", sized("over", 2 * MB + 1), FOREVER);

  assert.deepEqual([kept.has("fits"), kept.has("over")], [true, false]);
});

test("an answer too big to keep also takes away the one it would replace", () => {
  const { kept } = keeping();
  kept.keep("a", "old", FOREVER);

  kept.keep("a", sized("a", 3 * MB), FOREVER);

  assert.equal(kept.get("a"), null);
});

test("24 MB is kept whole, and past it the least used goes first", () => {
  const { kept } = keeping();
  const keys = Array.from({ length: 12 }, (_, i) => `answer ${i}`);
  for (const key of keys) kept.keep(key, sized(key, 2 * MB), FOREVER);
  assert.deepEqual([kept.size, kept.characters], [12, 24 * MB]);

  kept.get("answer 0");
  kept.keep("new", "1", FOREVER);

  assert.deepEqual([kept.has("answer 0"), kept.has("answer 1"), kept.has("answer 2"), kept.has("new")], [true, false, true, true]);
});

test("an answer kept again under the same key is counted once", () => {
  const { kept } = keeping();

  kept.keep("key", "12345", FOREVER);
  kept.keep("key", "123", FOREVER);

  assert.deepEqual([kept.size, kept.characters, kept.get("key")], [1, 6, "123"]);
});
