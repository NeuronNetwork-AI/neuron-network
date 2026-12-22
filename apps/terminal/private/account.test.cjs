"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const { waitingConversation, HEADER } = require("./account.cjs");

const question = (over = {}) => ({
  owner: Buffer.alloc(32, 1),
  model: Buffer.alloc(32, 2),
  id: 0x0102030405060708n,
  vocab: 49152,
  bos: 1,
  sampling: { temp: 45875, minP: 6554, repeat: 75366, repeatWindow: 64 },
  rng: 0x1122334455667788n,
  requestSlot: 123456789,
  maxNew: 192,
  tokens: [1, 9, 8, 7],
  ...over,
});

test("a private question is laid out as the lane lays out a conversation waiting on an Ask", () => {
  const d = waitingConversation(question());
  assert.equal(d.length, HEADER + 4 * (4 + 192), "room for the question and the whole answer");
  assert.equal(d.subarray(0, 4).toString(), "NLC1");
  assert.equal(d[4], 1, "version");
  assert.equal(d[5], 1, "waiting");
  assert.equal(d[6], 0, "no answer yet");
  assert.deepEqual(d.subarray(8, 40), Buffer.alloc(32, 1), "owner");
  assert.deepEqual(d.subarray(40, 72), Buffer.alloc(32, 2), "model");
  assert.equal(d.readBigUInt64LE(72), 0x0102030405060708n, "id");
  assert.equal(d.readUInt32LE(80), 196, "capacity");
  assert.equal(d.readUInt32LE(84), 4, "tokens held");
  assert.equal(d.readUInt32LE(88), 0, "answered");
  assert.equal(d.readUInt32LE(92), 49152, "vocabulary");
  assert.equal(d.readUInt32LE(96), 1, "BOS");
  assert.deepEqual([100, 104, 108, 112].map((o) => d.readUInt32LE(o)), [45875, 6554, 75366, 64], "sampling");
  assert.equal(d[116], 0, "no level stored");
  assert.equal(d.readBigUInt64LE(120), 0x1122334455667788n, "random state");
  assert.equal(d.readBigUInt64LE(128), 123456789n, "request slot");
  assert.equal(d.readUInt32LE(136), 192, "max_new");
  assert.equal(d.readUInt32LE(140), 4, "every token is read");
  assert.equal(d.readBigUInt64LE(144), 0n, "nothing held");
  assert.equal(d.readBigUInt64LE(152), 0n, "no answer slot");
  assert.deepEqual(d.subarray(160, 192), Buffer.alloc(32), "no fingerprint");
  assert.deepEqual([0, 1, 2, 3].map((i) => d.readUInt32LE(HEADER + 4 * i)), [1, 9, 8, 7]);
  assert.ok(d.subarray(HEADER + 16).every((b) => b === 0), "zeros after the tokens");
});

test("the layout is pinned: a change to it is a change to what machines are sent", () => {
  const hash = crypto.createHash("sha256").update(waitingConversation(question())).digest("hex");
  assert.equal(hash, "750771c8c54c7860a40c3d66a6fe24b2f6742465597e735a2e4c861854b26487");
});

test("a random state of zero is refused, since the engine's dice can't start from it", () => {
  assert.throws(() => waitingConversation(question({ rng: 0n })), /can't be zero/);
});
