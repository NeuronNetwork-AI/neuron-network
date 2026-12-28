import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { place } from "./fixtures/world.ts";
import { openRecord, startPages } from "../record.ts";

const SETTINGS = { url: "http://node.test", key: undefined, id: 1, program: undefined, log: null, priority: 0 };

test("a record that can't be opened is said, and the story goes on without one", (t) => {
  const said: string[] = [];
  assert.equal(openRecord(place(t), (line) => said.push(line)), null);
  assert.equal(said.length, 1);
  assert.match(said[0] ?? "", /^no record of the story is being kept: /);
});

test("pages that can't be posted are said, and the story goes on without them", (t) => {
  const said: string[] = [];
  const log = (line: string) => said.push(line);
  const record = openRecord(path.join(place(t), "story.jsonl"), log);
  assert.equal(startPages(SETTINGS, null, log), null);
  assert.equal(startPages(SETTINGS, record, log), null);
  assert.deepEqual(said, [
    "the story's pages aren't being posted: the story has no record here (TERMINAL_STATE)",
    "the story's pages aren't being posted: PAGES_RPC_URL and the recorder's key (PAGES_KEY or PAGES_KEYPAIR) have to be set",
  ]);
});
