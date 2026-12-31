import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { reconnecting, withReconnecting, GRACE } from "../reconnecting.ts";
import type { Writer } from "../lending/writers.ts";
import { LastAsked } from "../lending/last-asked.ts";

const MINUTE = 60_000;
const startedAt = Date.parse("2026-12-01T12:00:00Z");
const writersFrom = (part: object[]) => part as Writer[];
const after = (ms: number) => startedAt + ms;

test("a writer that asked for work just before the start shows reconnecting for two minutes", () => {
  const last = after(-5_000);
  assert.equal(reconnecting({ startedAt, now: after(10_000), last }), true);
  assert.equal(reconnecting({ startedAt, now: after(GRACE - 1), last }), true);
  assert.equal(reconnecting({ startedAt, now: after(GRACE), last }), false);
});

test("a machine that came back since the start shows its usual status", () => {
  assert.equal(reconnecting({ startedAt, now: after(30_000), last: after(20_000) }), false);
});

test("a machine that wasn't working before the start, or never checked in, doesn't show it", () => {
  assert.equal(reconnecting({ startedAt, now: after(10_000), last: after(-6 * MINUTE) }), false);
  assert.equal(reconnecting({ startedAt, now: after(10_000), last: null }), false);
});

test("the list marks each writer that was working, never one that is out, and keeps the rest", () => {
  const writers = writersFrom([{ key: "writer-away", out: false, written: 7 }, { key: "writer-out", out: true }, { key: "writer-new", out: false }]);
  const asked: Record<string, number> = { "writer-away": after(-2_000), "writer-out": after(-2_000) };

  const shown = withReconnecting(writers, { startedAt, now: after(MINUTE), lastAsked: (key) => asked[key] ?? null });

  assert.deepEqual(shown, [{ key: "writer-away", out: false, written: 7, reconnecting: true }, { key: "writer-out", out: true, reconnecting: false }, { key: "writer-new", out: false, reconnecting: false }]);
});

test("when writers last asked is kept across a restart, saved at most once a minute and on stopping", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "asked-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "asked.json");
  const asked = new LastAsked(file);
  assert.equal(asked.last("a"), null);
  asked.note("a", after(0));
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { a: after(0) });
  asked.note("a", after(30_000));
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { a: after(0) }, "not saved again within the minute");
  assert.equal(asked.last("a"), after(30_000));
  asked.save();
  assert.equal(new LastAsked(file).last("a"), after(30_000));
});

test("a broken file of when writers asked starts empty and says so", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "asked-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "asked.json");
  fs.writeFileSync(file, "{not json");
  const said: string[] = [];
  const asked = new LastAsked(file, { log: (line) => said.push(line) });
  assert.equal(asked.last("a"), null);
  assert.match(said[0] ?? "", /can't be read/);
});
