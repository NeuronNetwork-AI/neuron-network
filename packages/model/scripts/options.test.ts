import assert from "node:assert/strict";
import test from "node:test";
import { found } from "./options.ts";

test("found refuses a value that isn't there", () => {
  for (const missing of [null, undefined]) assert.throws(() => found(missing), assert.AssertionError, String(missing));
});

test("found gives back 0, an empty text and false as they are", () => {
  for (const value of [0, "", false]) assert.equal(found(value), value);
});
