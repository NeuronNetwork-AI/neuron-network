import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Tokenizer } from "../tokenizer.ts";
import { failsUntilFixed } from "../../../tests/shared/fails-until-fixed.ts";

const BYTES = Array.from({ length: 256 }, (_, i) => `<0x${i.toString(16).toUpperCase().padStart(2, "0")}>`);
const WORDS = [" ", "h", "i", "hi", " h"];
const SPACE = 259;
const H = 260;
const I = 261;
const HI = 262;
const SPACE_H = 263;

function entry(score: number, piece: string, length = Buffer.byteLength(piece)) {
  const head = Buffer.alloc(8);
  head.writeFloatLE(score, 0);
  head.writeInt32LE(length, 4);
  return Buffer.concat([head, Buffer.from(piece)]);
}

function fileOf(t: TestContext, ...entries: Buffer[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tokenizer-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "tokenizer.bin");
  fs.writeFileSync(file, Buffer.concat([Buffer.alloc(4), ...entries]));
  return file;
}

function tokenizer(t: TestContext, scores: Record<string, number> = {}) {
  const pieces = ["<unk>", "<s>", "</s>", ...BYTES, ...WORDS];
  return Tokenizer.fromFile(fileOf(t, ...pieces.map((p) => entry(scores[p] ?? -1000, p))));
}

test("empty text is only the start token", (t) => {
  assert.deepEqual(tokenizer(t).encode(""), [1]);
});

test("empty text added to a conversation is no tokens at all", (t) => {
  assert.deepEqual(tokenizer(t).encode("", false), []);
});

test("a character with no piece of its own becomes its UTF-8 bytes", (t) => {
  const tokens = tokenizer(t).encode("é");

  assert.deepEqual(tokens, [1, SPACE, 198, 172]);
});

test("a character split over several byte tokens reads back whole", (t) => {
  assert.equal(tokenizer(t).decode([198, 172]), "é");
});

test("the pair with the higher score is joined first", (t) => {
  const tokens = tokenizer(t, { hi: -1, " h": -2 }).encode("hi");

  assert.deepEqual(tokens, [1, SPACE, HI]);
});

test("when the other pair scores higher it is joined instead", (t) => {
  const tokens = tokenizer(t, { hi: -2, " h": -1 }).encode("hi");

  assert.deepEqual(tokens, [1, SPACE_H, I]);
});

test("the space a first word starts with is left out right after the start token", (t) => {
  assert.equal(tokenizer(t).decode([SPACE_H, I]), "hi");
});

test("the same space is kept when the words follow an earlier one", (t) => {
  assert.equal(tokenizer(t).decode([SPACE_H, I], H), " hi");
});

test("a token the vocabulary doesn't have adds nothing to the text", (t) => {
  assert.equal(tokenizer(t).decode([H, 9999, I]), "hi");
});

test("a file whose last piece is cut short is refused", (t) => {
  const file = fileOf(t, entry(0, "hi"), entry(0, "ho", 5));

  assert.throws(() => Tokenizer.fromFile(file), /is not a llama2\.c tokenizer file/);
});

test("a file with a negative piece length is refused", (t) => {
  const file = fileOf(t, entry(0, "hi", -1));

  assert.throws(() => Tokenizer.fromFile(file), /is not a llama2\.c tokenizer file/);
});

test("a file cut inside an entry's score and length is refused", failsUntilFixed("tokenizer.ts loads a cut file and drops the cut entry without a word", (t: TestContext) => {
  const file = fileOf(t, entry(0, "hi"), entry(0, "ho").subarray(0, 5));

  assert.throws(() => Tokenizer.fromFile(file), /is not a llama2\.c tokenizer file/);
}));

test("a file with no pieces in it is refused", failsUntilFixed("tokenizer.ts loads an empty vocabulary and fails later, on the first question", (t: TestContext) => {
  const file = fileOf(t);

  assert.throws(() => Tokenizer.fromFile(file), /is not a llama2\.c tokenizer file/);
}));
