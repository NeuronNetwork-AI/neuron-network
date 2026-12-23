"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { chapterOpening, chatSystem } = require("../prompts.ts");

test("every opening is used before one comes back, also when there are seven or fourteen of them", () => {
  for (const count of [7, 14]) {
    const openings = Array.from({ length: count }, (_, i) => `Day ${i}`);
    const used = new Set(openings.map((_, i) => chapterOpening(openings, i + 2, 5)));
    assert.equal(used.size, count);
  }
});

test("a story without openings has none to give", () => {
  assert.equal(chapterOpening([], 3, 5), null);
});

test("a cast of more than ten is counted in figures", () => {
  const cast = Array.from({ length: 11 }, () => ({ name: "Ben", about: "a brave boy" }));
  assert.match(chatSystem(cast), /^You write a children's story about 11 friends: /);
});
