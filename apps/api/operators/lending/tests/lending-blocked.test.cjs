"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { machineRows, STATUSES } = require("../machines.ts");

const WALLET = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const KEYS = ["11111111111111111111111111111112", "11111111111111111111111111111113", "11111111111111111111111111111114", "11111111111111111111111111111115"];

function rows(wrongs) {
  const links = new Map(KEYS.map((k) => [k, { wallet: WALLET, letIn: true }]));
  const standing = Object.fromEntries(KEYS.map((k, i) => [k, { written: 0, wrong: wrongs[i] }]));
  return machineRows({ links, invited: KEYS, requests: [], standing, chances: 3, passing: new Set([WALLET]), wallet: WALLET });
}

test("once three machines of a wallet are out the wallet is blocked and its other machines say so", () => {
  assert.deepEqual(rows([3, 3, 3, 0]).map((r) => r.status), ["out", "out", "out", "blocked"]);
  assert.ok(STATUSES.includes("blocked"));
});

test("two machines out do not block the wallet", () => {
  assert.deepEqual(rows([3, 3, 0, 0]).map((r) => r.status), ["out", "out", "trial", "trial"]);
});
