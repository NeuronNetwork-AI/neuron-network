import assert from "node:assert/strict";
import { test } from "node:test";
import { readSettings } from "../index.ts";

const read = (env: Record<string, string>) => readSettings({ argv: [], env }).privateQuestions;

test("private questions are closed until a folder is named", () => {
  assert.equal(read({}), null);
  assert.equal(read({ PRIVATE_QUESTIONS: " " }), null);
  assert.deepEqual(read({ PRIVATE_QUESTIONS: "/data/private" }), { folder: "/data/private" });
});
