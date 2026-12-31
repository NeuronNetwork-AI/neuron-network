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

const UNREADABLE = [
  { what: "is broken", text: "{nope" },
  { what: "is empty", text: "" },
  { what: "holds no story", text: "null" },
  { what: "is from another version", text: JSON.stringify({ version: 2, model: MODEL, n: 310_262 }) },
];
for (const { what, text } of UNREADABLE) {
  test(`a saved story that ${what} stops the start, and stays as it is`, (t) => {
    const file = place(t, text);

    assert.throws(() => openState({ file, model: MODEL }).load(), /^Error: the story saved in .*state\.json can't be read: .*\. Not starting it over/);

    assert.equal(fs.readFileSync(file, "utf8"), text);
  });
}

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
