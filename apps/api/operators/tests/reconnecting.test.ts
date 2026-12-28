import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { reconnecting, withReconnecting, GRACE } from "../reconnecting.ts";
import type { Machines } from "../reconnecting.ts";
import { LastAsked } from "../lending/last-asked.ts";

const MINUTE = 60_000;
const startedAt = Date.parse("2026-12-01T12:00:00Z");
const machines = (part: object) => part as Machines;
const after = (ms: number) => startedAt + ms;

test("a writer that asked for work just before the start shows reconnecting for two minutes", () => {
  const last = after(-5_000);
  assert.equal(reconnecting({ job: "write", startedAt, now: after(10_000), last }), true);
  assert.equal(reconnecting({ job: "write", startedAt, now: after(GRACE - 1), last }), true);
  assert.equal(reconnecting({ job: "write", startedAt, now: after(GRACE), last }), false);
});

test("a machine that came back since the start shows its usual status", () => {
  assert.equal(reconnecting({ job: "write", startedAt, now: after(30_000), last: after(20_000) }), false);
  assert.equal(reconnecting({ job: "check", startedAt, now: after(30_000), last: after(0) }), false);
});

test("a machine that wasn't working before the start, or never checked in, doesn't show it", () => {
  assert.equal(reconnecting({ job: "write", startedAt, now: after(10_000), last: after(-6 * MINUTE) }), false);
  assert.equal(reconnecting({ job: "check", startedAt, now: after(10_000), last: after(-13 * MINUTE) }), false);
  assert.equal(reconnecting({ job: "write", startedAt, now: after(10_000), last: null }), false);
  assert.equal(reconnecting({ job: "check", startedAt, now: after(10_000), last: NaN }), false);
});

test("a checker shows it until its next report is due, or for two minutes when that comes sooner", () => {
  const early = after(-1 * MINUTE);
  assert.equal(reconnecting({ job: "check", startedAt, now: after(10 * MINUTE), last: early }), true);
  assert.equal(reconnecting({ job: "check", startedAt, now: after(11 * MINUTE), last: early }), false);
  const late = after(-11 * MINUTE);
  assert.equal(reconnecting({ job: "check", startedAt, now: after(GRACE - 1), last: late }), true);
  assert.equal(reconnecting({ job: "check", startedAt, now: after(GRACE), last: late }), false);
});

test("a job the list doesn't have is a mistake", () => {
  const notOnTheList = { job: "lend", startedAt, now: startedAt, last: startedAt } as unknown as Parameters<typeof reconnecting>[0];
  assert.throws(() => reconnecting(notOnTheList), /no job called lend/);
});

test("the list marks each checker and writer, never a writer that is out, and keeps the rest", () => {
  const checked = {
    count: 2,
    active: 1,
    list: [
      { key: "checker-back", last: new Date(after(30_000)).toISOString() },
      { key: "checker-away", last: new Date(after(-3 * MINUTE)).toISOString() },
    ],
  };
  const writers = [
    { key: "writer-away", out: false },
    { key: "writer-out", out: true },
    { key: "writer-new", out: false },
  ];
  const asked: Record<string, number> = { "writer-away": after(-2_000), "writer-out": after(-2_000) };
  const pending = [{ key: "joining" }];
  const list = withReconnecting(machines({ checked, writers, pending }), { startedAt, now: after(MINUTE), lastAsked: (key) => asked[key] ?? null });
  assert.equal(list.count, 2);
  assert.equal(list.active, 1);
  assert.deepEqual(list.pending, pending);
  assert.deepEqual(list.list.map((c) => [c.key, c.reconnecting]), [["checker-back", false], ["checker-away", true]]);
  assert.deepEqual(list.writers?.map((w) => [w.key, w.reconnecting]), [["writer-away", true], ["writer-out", false], ["writer-new", false]]);
  assert.equal(withReconnecting(machines({ checked, writers: null, pending }), { startedAt, now: after(MINUTE), lastAsked: () => null }).writers, null);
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
