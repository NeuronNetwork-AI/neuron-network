"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { place } = require("../../tests/fixtures/world.ts");
const { MAX_TEXT_LEN, cutPage } = require("../cutting.ts");
const { textLine } = require("../text.ts");

const AT = "2026-12-06T00:10:00.000Z";
const entry = (n, line) => ({ at: AT, chain: 1, type: "line", n, who: "ben", kind: "speech", question: "What?", line, raw: line, seed: 1, slots: [n, n], promptTx: "tx", prev: null });
const sized = (n, bytes) => {
  const empty = Buffer.byteLength(textLine(entry(n, ""))) + 1;
  const one = Buffer.byteLength(textLine(entry(n, "a"))) + 1 - empty;
  return entry(n, "a".repeat((bytes - empty) / one));
};
function fileOf(t, entries) {
  const file = path.join(place(t), "story.jsonl");
  fs.writeFileSync(file, entries.map((it) => `${JSON.stringify(it)}\n`).join(""));
  return file;
}
const cut = (file) => cutPage(file, { index: 0, offset: 0 }, Date.parse(AT));

test("a page that would grow past its largest size ends before the entry that doesn't fit, in the middle of the hour", (t) => {
  const file = fileOf(t, [sized(1, MAX_TEXT_LEN - 1000), sized(2, 1000), entry(3, "One more.")]);
  const page = cut(file);
  assert.equal(page.header.textLen, MAX_TEXT_LEN);
  assert.deepEqual([page.header.firstTurn, page.header.lastTurn], [1, 2]);
});

test("an entry too long for any page is said", (t) => {
  assert.throws(() => cut(fileOf(t, [sized(1, MAX_TEXT_LEN + 2)])), /^Error: entry 0 of .* is too long for a page$/);
});
