import test from "node:test";
import assert from "node:assert/strict";
import { reconnecting } from "../reconnecting.ts";

const MINUTE = 60_000;
const startedAt = Date.parse("2026-12-01T12:00:00Z");

test("a writer that asked exactly five minutes before the start shows reconnecting, and one a millisecond earlier doesn't", () => {
  const shown = [5 * MINUTE, 5 * MINUTE + 1].map((before) => reconnecting({ startedAt, now: startedAt + 1000, last: startedAt - before }));

  assert.deepEqual(shown, [true, false]);
});
