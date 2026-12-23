"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { isAddress } = require("../address.ts");

const ADDRESS = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";

test("a key's address is one, and other text and other values aren't", () => {
  assert.equal(isAddress(ADDRESS), true);
  for (const other of ["", "nope", `${ADDRESS} `, `${ADDRESS}1`, "1".repeat(31), "1".repeat(33), "0OIl", undefined, null, 7, [ADDRESS]]) assert.equal(isAddress(other), false, String(other));
});
