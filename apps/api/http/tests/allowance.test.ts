import test from "node:test";
import assert from "node:assert/strict";
import { allowance } from "../index.ts";

const WINDOW_START = 1_800_000_000_000;

function counted() {
  const clock = { t: WINDOW_START };
  return { clock, allowed: allowance({ now: () => clock.t }) };
}

test("one viewer gets 300 calls and not one more, while another is still answered", () => {
  const { allowed } = counted();
  assert.equal(allowed("a", 299), true);
  assert.equal(allowed("a", 1), true);
  assert.equal(allowed("a", 1), false);
  assert.equal(allowed("b", 300), true);
});

test("everyone together gets 3,000 calls and not one more", () => {
  const { allowed } = counted();
  for (let i = 0; i < 10; i++) assert.equal(allowed(`viewer ${i}`, 300), true);
  assert.equal(allowed("one more", 1), false);
});

test("a request that is turned away uses nothing up", () => {
  const { allowed } = counted();
  allowed("a", 290);
  assert.equal(allowed("a", 20), false);
  assert.equal(allowed("a", 10), true);
});

test("the count starts again every ten seconds, for the viewer and for everyone", () => {
  const { allowed, clock } = counted();
  for (let i = 0; i < 10; i++) allowed(`viewer ${i}`, 300);
  clock.t += 9_999;
  assert.equal(allowed("viewer 0", 1), false);
  clock.t += 1;
  for (let i = 0; i < 10; i++) assert.equal(allowed(`viewer ${i}`, 300), true);
});

test("a count of one's own has limits of its own", () => {
  const allowed = allowance({ now: () => WINDOW_START, most: { perClient: 2, total: 3 } });

  assert.deepEqual([allowed("a", 2), allowed("a", 1), allowed("b", 1), allowed("b", 1)], [true, false, true, false]);
});

test("two allowances don't share a count", () => {
  const first = counted();
  const second = counted();
  first.allowed("a", 300);
  assert.equal(second.allowed("a", 300), true);
});
