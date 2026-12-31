import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { toBase64 } from "../../../../packages/private-question/bytes.ts";
import { writeKnown } from "../../../../packages/private-question/known/index.ts";
import { aQuestion } from "../../../../packages/private-question/tests/a-question.ts";
import { anAnswer } from "../../../../packages/private-question/tests/a-receipt.ts";
import { readFolder } from "../folder.ts";

const MODEL = "ab".repeat(32);
const LOCK_KEY = toBase64(new Uint8Array(1216).fill(3));
const EIGHT = Array.from({ length: 8 }, (_, at) => JSON.stringify({ machine: String(at).repeat(64), lockKey: LOCK_KEY, model: MODEL }));
const KNOWN = writeKnown({ question: aQuestion({ model: MODEL }), answer: anAnswer() });

function reading(t: TestContext, machines: readonly string[], known: readonly string[] = [KNOWN]) {
  const folder = mkdtempSync(path.join(os.tmpdir(), "private-"));
  t.after(() => rmSync(folder, { recursive: true }));
  writeFileSync(path.join(folder, "machines.jsonl"), machines.join("\n"));
  writeFileSync(path.join(folder, "known-questions.jsonl"), `${known.join("\n")}\n`);
  return { folder, read: () => readFolder(folder) };
}

test("each machine in the folder counts once, with the questions known for its model", (t) => {
  const { folder, read } = reading(t, [...EIGHT, "", EIGHT[0] ?? ""], [KNOWN, KNOWN]);
  const { machines, known, marksFile } = read();

  assert.deepEqual(machines.map(({ id }) => id), ["0", "1", "2", "3", "4", "5", "6", "7"].map((digit) => digit.repeat(64)));
  assert.equal(known.get(MODEL)?.length, 2);
  assert.equal(marksFile, path.join(folder, "marks.jsonl"));
});

test("a folder that can't work stops the server with the reason", (t) => {
  const other = (EIGHT[7] ?? "").replace(MODEL, "cd".repeat(32));

  assert.throws(reading(t, []).read, /lists no machine/);
  assert.throws(reading(t, EIGHT.slice(1)).read, /at least 8 machines, and machines.jsonl lists 7/);
  assert.throws(reading(t, [...EIGHT.slice(0, 7), other]).read, /lists 7 with the model abab/);
  assert.throws(reading(t, EIGHT, []).read, /no question for the model abab.*can't be tested/);
  assert.throws(reading(t, [...EIGHT, '{"machine":"8"}']).read, /line 9 of .*machines.jsonl can't be read/);
  assert.throws(reading(t, EIGHT, [KNOWN, "{}"]).read, /line 2 of .*known-questions.jsonl can't be read/);
});
