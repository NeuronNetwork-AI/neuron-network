import test from "node:test";
import assert from "node:assert/strict";
import { reconnecting } from "../reconnecting.ts";

const MINUTE = 60_000;
const startedAt = Date.parse("2026-12-01T12:00:00Z");

const LIMITS: [who: string, job: "write" | "check", before: number][] = [
  ["a writer that asked exactly five minutes before the start", "write", 5 * MINUTE],
  ["a checker that reported exactly twelve minutes before the start", "check", 12 * MINUTE],
];
for (const [who, job, before] of LIMITS) {
  test(`${who} shows reconnecting`, () => {
    assert.equal(reconnecting({ job, startedAt, now: startedAt + 1000, last: startedAt - before }), true);
  });
}
