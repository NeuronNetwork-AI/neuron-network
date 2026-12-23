"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { readerModels, readerSessionsFile } = require("./models.ts");

const SMALL = { id: "small", model: "smol", name: "Small", line: "Quick." };

function listed(t, value) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-chat-models-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "models.json");
  fs.writeFileSync(file, JSON.stringify(value));
  return readerModels({ file, model: "first", name: "First" });
}

test("without a list, readers get the chain's first model alone", () => {
  assert.deepEqual(readerModels({ file: undefined, model: "first", name: "First" }), [{ id: "first", model: "first", name: "First", line: "", address: null }]);
});

test("a list is taken in its order, with everything an entry says", (t) => {
  const big = { ...SMALL, id: "big", address: "A", system: "Be brief.", holders: true };
  assert.deepEqual(listed(t, [SMALL, big]), [{ ...SMALL, address: null }, big]);
});

test("a list that can't be used is refused", (t) => {
  assert.throws(() => listed(t, []), /must list at least one model/);
  assert.throws(() => listed(t, { models: [SMALL] }), /must list at least one model/);
  for (const key of ["id", "model", "name", "line"]) assert.throws(() => listed(t, [{ ...SMALL, [key]: "" }]), /every model needs an id, a model, a name and a line/, key);
  assert.throws(() => listed(t, [null]), /every model needs/);
  assert.throws(() => listed(t, [SMALL, SMALL]), /two models have the same id/);
  for (const key of ["address", "system"]) assert.throws(() => listed(t, [{ ...SMALL, [key]: 5 }]), /"address" and "system" are text \(small\)/, key);
});

test("whether a model is gated is never guessed from a word", (t) => {
  assert.throws(() => listed(t, [{ ...SMALL, holders: "yes" }]), /"holders" is true or false \(small\)/);
  assert.equal(listed(t, [{ ...SMALL, holders: false }])[0].holders, false);
});

test("the first model's sessions are kept in the file named, and each other model's beside it", () => {
  assert.equal(readerSessionsFile("/d/sessions.json", "small", 0), "/d/sessions.json");
  assert.equal(readerSessionsFile("/d/sessions.json", "big", 1), "/d/sessions-big.json");
  assert.equal(readerSessionsFile("/d/sessions", "big", 1), "/d/sessions-big");
  assert.equal(readerSessionsFile(null, "big", 1), null);
});
