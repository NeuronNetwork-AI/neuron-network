"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { reconnecting } = require("../reconnecting.ts");

const MINUTE = 60_000;
const startedAt = Date.parse("2026-12-01T12:00:00Z");

const LIMITS = [
  ["a writer that asked exactly five minutes before the start", "write", 5 * MINUTE],
  ["a checker that reported exactly twelve minutes before the start", "check", 12 * MINUTE],
];
for (const [who, job, before] of LIMITS) {
  test(`${who} shows reconnecting`, () => {
    assert.equal(reconnecting({ job, startedAt, now: startedAt + 1000, last: startedAt - before }), true);
  });
}
