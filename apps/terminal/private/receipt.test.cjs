"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { fingerprint, newSalt, Receipts } = require("./receipt.cjs");

const answer = { salt: Buffer.alloc(32, 7), model: Buffer.alloc(32, 9), prompt: [1, 2, 3], answer: [4, 5] };
const ID = "c".repeat(64);

function receiptsIn(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "receipts-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "private-receipts.jsonl");
}

test("the fingerprint is pinned: a change to how it is made breaks every receipt already given", () => {
  assert.equal(fingerprint(answer), "479030bce1532430a682bf39d475b07346d90938c3882440ea3d330c9de69fe2");
});

test("every part of the answer changes the fingerprint, and so does where the question ends", () => {
  const base = fingerprint(answer);
  for (const over of [{ salt: Buffer.alloc(32, 8) }, { model: Buffer.alloc(32, 8) }, { prompt: [1, 2, 4] }, { answer: [4, 6] }, { prompt: [1, 2], answer: [3, 4, 5] }]) {
    assert.notEqual(fingerprint({ ...answer, ...over }), base, JSON.stringify(Object.keys(over)));
  }
});

test("a salt or a model that isn't 32 bytes is refused", () => {
  assert.throws(() => fingerprint({ ...answer, salt: Buffer.alloc(16) }), /32-byte/);
  assert.throws(() => fingerprint({ ...answer, model: Buffer.alloc(31) }), /32-byte/);
});

test("each salt is new", () => {
  const [a, b] = [newSalt(), newSalt()];
  assert.equal(a.length, 32);
  assert.notDeepEqual(a, b);
});

test("a receipt kept can be found again after a restart, and one never given can't", (t) => {
  const file = receiptsIn(t);
  const at = Date.parse("2026-12-22T10:00:00Z");
  assert.equal(new Receipts(file, () => at).add({ id: ID, model: "Model", machines: ["a", "b"] }), true);
  const again = new Receipts(file);
  assert.deepEqual(again.find(ID), { id: ID, model: "Model", machines: ["a", "b"], at: "2026-12-22T10:00:00.000Z" });
  assert.equal(again.find("d".repeat(64)), null);
  assert.equal(again.find("not an id"), null);
  assert.equal(new Receipts(receiptsIn(t)).find(ID), null, "nothing kept yet");
});

test("the log of receipts holds what a receipt says and nothing else", (t) => {
  const file = receiptsIn(t);
  const receipts = new Receipts(file);
  receipts.add({ id: ID, model: "Model", machines: ["a", "b"] });
  receipts.add({ id: "e".repeat(64), model: "Model", machines: ["a", "b"] });
  const entries = fs.readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  for (const e of entries) assert.deepEqual(Object.keys(e).sort(), ["at", "id", "machines", "model", "prev", "type"]);
  assert.equal(entries[0].prev, null);
  assert.match(entries[1].prev, /^[0-9a-f]{64}$/, "each names the one before");
});
