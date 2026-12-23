import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openState } from "../index.ts";
import type { StoryPlace } from "../saved.ts";

const MODEL = "a-model";
const at = (n: number) => ({ n }) as StoryPlace;
function place(t: TestContext, text?: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-story-saved-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "deep", "state.json");
  if (text !== undefined) {
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, text);
  }
  return file;
}

test("a saved story comes back for the same model, and leaves no half-written file", (t) => {
  const file = place(t);
  const state = openState({ file, model: MODEL });
  assert.equal(state.load(), null);
  state.save(at(7));
  assert.deepEqual(openState({ file, model: MODEL }).load(), { version: 1, model: MODEL, n: 7 });
  assert.equal(openState({ file, model: "another" }).load(), null);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ["state.json"]);
});

test("a file that is broken or from another version starts the story over", (t) => {
  assert.equal(openState({ file: place(t, "{nope"), model: MODEL }).load(), null);
  assert.equal(openState({ file: place(t, JSON.stringify({ version: 2, model: MODEL })), model: MODEL }).load(), null);
});

test("with no file nothing is saved, and a file that can't be written is said and not thrown", (t) => {
  const said: string[] = [];
  const log = (m: string) => said.push(m);
  const nowhere = openState({ file: null, model: MODEL, log });
  nowhere.save(at(1));
  assert.equal(nowhere.load(), null);
  const blocked = path.join(place(t, "a file, not a folder"), "state.json");
  openState({ file: blocked, model: MODEL, log }).save(at(1));
  assert.equal(said.length, 1);
  assert.match(said[0] ?? "", /^couldn't save the story to .*state\.json: /);
});
