"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const U = require("../../apps/site/updating.js");

const here = "https://neuron.example/operators/";
const at = Date.parse("2026-12-01T12:00:00Z");
const run = (events) => events.reduce(U.next, U.start);

test("only calls to the server are watched, and only reads and chain calls count as slow", () => {
  assert.deepEqual(U.watched("/feed/operators/list", "GET", here), { timed: true });
  assert.deepEqual(U.watched("https://neuron.example/rpc", "POST", here), { timed: true });
  assert.deepEqual(U.watched("/feed/ask", "POST", here), { timed: false });
  assert.deepEqual(U.watched("/sync/work/take", "POST", here), { timed: false });
  assert.deepEqual(U.watched("http://127.0.0.1:4174/feed/models", "GET", "http://localhost:8000/models/"), { timed: true });
  assert.equal(U.watched("/feedback", "GET", here), null);
  assert.equal(U.watched("brand/zoom-data.json", "GET", here), null);
  assert.equal(U.watched("https://api.devnet.solana.com/rpc", "POST", here), null);
});

test("only a 503 that says the server is down is a restart", () => {
  assert.equal(U.outcome(503, { error: "down" }), "down");
  assert.equal(U.outcome(503, { error: "log" }), "ok");
  assert.equal(U.outcome(503, null), "ok");
  assert.equal(U.outcome(200, { error: "down" }), "ok");
});

test("the line shows while a call takes more than four seconds, and goes once calls answer", () => {
  const slow = run([{ type: "slow" }]);
  assert.equal(U.showing(slow, at), true);
  const answered = U.next(slow, { type: "done", wasSlow: true, outcome: "ok", at });
  assert.equal(U.showing(answered, at), false);
});

test("a slow call that gives up, or a 503 down, keeps the line up until a call answers or a minute passes", () => {
  for (const end of [{ wasSlow: true, outcome: "failed" }, { wasSlow: false, outcome: "down" }]) {
    const events = end.wasSlow ? [{ type: "slow" }] : [];
    const after = run([...events, { type: "done", ...end, at }]);
    assert.equal(U.showing(after, at + U.HOLD_MS - 1), true, JSON.stringify(end));
    assert.equal(U.showing(after, at + U.HOLD_MS), false, JSON.stringify(end));
    assert.equal(U.showing(U.next(after, { type: "done", wasSlow: false, outcome: "ok", at: at + 5000 }), at + 5000), false, JSON.stringify(end));
  }
});

test("a call that fails at once, with no network, doesn't show it", () => {
  assert.equal(U.showing(run([{ type: "done", wasSlow: false, outcome: "failed", at }]), at), false);
});

test("the line stays while another slow call is still waiting", () => {
  const two = run([{ type: "slow" }, { type: "slow" }, { type: "done", wasSlow: true, outcome: "ok", at }]);
  assert.equal(U.showing(two, at), true);
  assert.equal(U.showing(U.next(two, { type: "done", wasSlow: true, outcome: "ok", at }), at), false);
});
