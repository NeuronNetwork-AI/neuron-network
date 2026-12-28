import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { place } from "../../tests/fixtures/world.ts";
import { found } from "../../../../../tests/shared/found.ts";
import { cutPage } from "../cutting.ts";
import { readEntries } from "../record-file.ts";

const time = (clock: string) => `2026-12-06T${clock}.000Z`;
const START = { index: 0, offset: 0 };

function fileOf(t: TestContext, entries: object[]) {
  const file = path.join(place(t), "story.jsonl");
  fs.writeFileSync(file, entries.map((entry) => `${JSON.stringify(entry)}\n`).join(""));
  return file;
}
const cut = (t: TestContext, entries: object[], now: string) => cutPage(fileOf(t, entries), START, Date.parse(time(now)));

test("an hour's page waits one minute after the hour for its last entries", (t) => {
  const entries = [{ at: time("10:10:00"), type: "line", n: 1, line: "Hello." }];
  assert.equal(cut(t, entries, "11:00:59"), null);
  assert.equal(found(cut(t, entries, "11:01:00")).header.lastEntry, 0);
});

test("an entry without a time stays in the page of the entries around it", (t) => {
  const entries = [{ type: "chapter", chapter: 1 }, { at: time("10:10:00"), type: "line", n: 1 }, { at: time("10:20:00"), type: "line", n: 2 }, { type: "chapter", chapter: 2 }, { at: time("11:10:00"), type: "line", n: 3 }];
  const { header } = found(cut(t, entries, "11:20:00"));
  assert.deepEqual([header.firstEntry, header.lastEntry], [0, 3]);
  assert.deepEqual([header.fromTs, header.toTs], [Date.parse(time("10:10:00")) / 1000, Date.parse(time("10:20:00")) / 1000]);
});

test("entries stay in one page when the server's clock was set back between them", (t) => {
  const entries = ["10:50:00", "09:55:00", "10:55:00"].map((clock, i) => ({ at: time(clock), type: "line", n: i + 1 }));
  assert.equal(found(cut(t, entries, "11:20:00")).header.lastEntry, 2);
});

test("a turn that passed counts among the page's turns, and not among its lines", (t) => {
  const entries = [{ at: time("10:10:00"), type: "line", n: 4 }, { at: time("10:11:00"), type: "pass", n: 5 }];
  const { firstTurn, lastTurn, lines } = found(cut(t, entries, "12:00:00")).header;
  assert.deepEqual({ firstTurn, lastTurn, lines }, { firstTurn: 4, lastTurn: 5, lines: 1 });
});

test("entries past the first megabyte of the file are found where they are", (t) => {
  const file = fileOf(t, [{ line: "a".repeat(700_000) }, { line: "b".repeat(700_000) }, { line: "c" }]);
  const ends: number[] = [];
  readEntries(file, START, ({ end }) => { ends.push(end); });
  assert.deepEqual(ends, [700_012, 1_400_024, 1_400_037]);
});
