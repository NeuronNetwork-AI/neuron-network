import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readerModels } from "../model-list.ts";

const SMALL = { id: "small", model: "smol", name: "Small", line: "Quick." };

function listed(t: TestContext, value: unknown) {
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
  const big = { ...SMALL, id: "big", address: "11111111111111111111111111111111", system: "Be brief.", holders: true };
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

test("a model with no address, or an empty one, is the chain's own", (t) => {
  for (const address of [undefined, null, ""]) assert.equal(listed(t, [{ ...SMALL, address }])[0]?.address, null);
});

test("an address that can't be one is refused at the start, before it could hide the models after it", (t) => {
  for (const address of ["not an address", "A"]) assert.throws(() => listed(t, [{ ...SMALL, address }]), /"address" is an address on the chain \(small\)/, address);
});

test("whether a model is gated is never guessed from a word", (t) => {
  assert.throws(() => listed(t, [{ ...SMALL, holders: "yes" }]), /"holders" is true or false \(small\)/);
  assert.equal(listed(t, [{ ...SMALL, holders: false }])[0]?.holders, false);
});

test("the live and staging lists in the image are read as the server reads them, and staging's has live's and more", () => {
  const read = (name: string) => readerModels({ file: fileURLToPath(new URL(`../../deploy/${name}`, import.meta.url)), model: "first", name: "First" });
  const [live, staging] = [read("chat-models.json"), read("chat-models-staging.json")];

  assert.deepEqual(staging.slice(0, live.length), live);
  assert.deepEqual(staging.slice(live.length).map(({ id, model }) => [id, model]), [["qwen3-8b", "qwen3-8b"], ["qwen3-14b", "qwen3-8b"], ["qwen3-32b", "qwen3-8b"]]);
});
