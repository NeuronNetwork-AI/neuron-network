"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { answerText, isNotice, postedCall } = require("../calls.ts");

const NOTICES = new Set(["getLatestBlockhash"]);
const REFUSED = { code: -32601, message: "Method not found: this endpoint is read-only" };

test("a lookup is taken as it was posted", () => {
  assert.deepEqual(postedCall({ id: 7, method: "getSlot", params: [1] }, undefined), { id: 7, method: "getSlot", params: [1], lookup: ["getSlot", [1]] });
});

for (const [what, posted, alsoPass, passes] of [
  ["a method nobody lists", { method: "requestAirdrop" }, NOTICES, false],
  ["a name every object has", { method: "toString" }, NOTICES, false],
  ["a method that isn't text", { method: ["getSlot"] }, NOTICES, false],
  ["what signing a notice needs, where models can be added", { method: "getLatestBlockhash" }, NOTICES, true],
  ["what signing a notice needs, where they can't", { method: "getLatestBlockhash" }, undefined, false],
]) {
  test(`${what} ${passes ? "passes" : "doesn't pass"}`, () => {
    assert.equal(postedCall(posted, alsoPass).lookup !== null, passes);
  });
}

test("only sending a transaction is a notice", () => {
  assert.deepEqual(["sendTransaction", "getSlot", undefined].map((method) => isNotice(postedCall({ method }, undefined))), [true, false, false]);
});

for (const [posted, id] of [[0, 0], [false, false], ["", ""], [null, null], [7, null], ["text", null], [[], null], [{}, null], [{ id: 0 }, 0], [{ id: "" }, ""]]) {
  test(`${JSON.stringify(posted)} is refused under the id ${JSON.stringify(id)}`, () => {
    assert.deepEqual(JSON.parse(answerText(postedCall(posted, undefined), undefined)), { jsonrpc: "2.0", id, error: REFUSED });
  });
}

test("the node's result is passed on as the text it is, and its error as it was", () => {
  const call = postedCall({ id: "a", method: "getSlot" }, undefined);

  assert.equal(answerText(call, { json: '{"n":18446744073709551615}' }), '{"jsonrpc":"2.0","id":"a","result":{"n":18446744073709551615}}');
  assert.equal(answerText(call, { error: { code: -1 } }), '{"jsonrpc":"2.0","id":"a","error":{"code":-1}}');
});
