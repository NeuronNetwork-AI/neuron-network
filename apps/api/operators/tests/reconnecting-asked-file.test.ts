import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { LastAsked } from "../lending/last-asked.ts";

const AT = 1796990400000;

function setup(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-asked-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const said: string[] = [];
  const open = (file = path.join(dir, "asked.json")) => new LastAsked(file, { log: (line) => said.push(line) });
  return { dir, file: path.join(dir, "asked.json"), said, open };
}

for (const text of ["[1796990400000]", "null", "7"]) {
  test(`a file of when writers asked that holds ${text} starts empty and says so`, (t) => {
    const { file, said, open } = setup(t);
    fs.writeFileSync(file, text);

    const asked = open();

    assert.equal(asked.last("0"), null);
    assert.match(said.join("\n"), /isn't a list of keys and times/);
  });
}

test("an entry that isn't a time is left out, and the others are kept", (t) => {
  const { file, open } = setup(t);
  fs.writeFileSync(file, JSON.stringify({ word: "yesterday", empty: null, good: AT }));

  const asked = open();

  assert.deepEqual([asked.last("word"), asked.last("empty"), asked.last("good")], [null, null, AT]);
});

test("a first start, with no file yet, says nothing", (t) => {
  const { said, open } = setup(t);

  const asked = open();

  assert.equal(asked.last("a"), null);
  assert.deepEqual(said, []);
});

test("a writer asking a whole minute after the last save is saved again", (t) => {
  const { file, open } = setup(t);
  const asked = open();
  asked.note("a", AT);

  asked.note("a", AT + 60_000);

  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { a: AT + 60_000 });
});

test("a time that couldn't be saved is logged, kept, and saved once the file can be written", (t) => {
  const { dir, said, open } = setup(t);
  const folder = path.join(dir, "later");
  const file = path.join(folder, "asked.json");
  const asked = open(file);
  asked.note("a", AT);
  assert.match(said.join("\n"), /asked\.json couldn't be saved/);
  fs.mkdirSync(folder);

  asked.save();

  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { a: AT });
});
