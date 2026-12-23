import assert from "node:assert/strict";

export function found<Found>(value: Found | null | undefined): Found {
  assert.ok(value);
  return value;
}
