import assert from "node:assert/strict";
import { test } from "node:test";
import { readSettings } from "../index.ts";

const EIGHT = Array.from({ length: 8 }, (_, at) => String(at).repeat(64));
const read = (env: Record<string, string>) => readSettings({ argv: [], env }).privateQuestions;

test("private questions are closed until machines are listed", () => {
  assert.equal(read({}), null);
  assert.equal(read({ PRIVATE_MACHINES: " " }), null);
});

test("each listed machine counts once, and proof against one is kept beside the state", () => {
  const settings = read({ PRIVATE_MACHINES: `${EIGHT.join(", ")}\n${EIGHT[0]}`, TERMINAL_STATE: "/data/state.json" });

  assert.deepEqual(settings, { machines: EIGHT, marksFile: "/data/private-marks.jsonl" });
});

test("a list that can't work stops the server with the reason", () => {
  const state = { TERMINAL_STATE: "/data/state.json" };

  assert.throws(() => read({ PRIVATE_MACHINES: [...EIGHT, "AB".repeat(32)].join(","), ...state }), /number 9 in the list isn't one/);
  assert.throws(() => read({ PRIVATE_MACHINES: EIGHT.slice(1).join(","), ...state }), /needs 8 machines or more.*lists 7/);
  assert.throws(() => read({ PRIVATE_MACHINES: EIGHT.join(",") }), /needs TERMINAL_STATE/);
});
