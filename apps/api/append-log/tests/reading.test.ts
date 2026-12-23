import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { AppendLog, checkLog, eachEntry } from "../index.ts";
import { MIB, line, linesOf, scratch, write } from "./fixtures/logs.ts";

test("reading a log longer than one part finds every entry and the same fingerprint", (t) => {
  const file = scratch(t);
  const log = new AppendLog(file);
  for (let n = 1; n <= 1500; n++) log.add(line(n, "x".repeat(700 + (n % 97))));
  log.add(line(1501, "y".repeat(MIB + 5000)));
  const read: unknown[] = [];

  eachEntry(file, (entry) => read.push(entry.n));

  assert.deepEqual(read, Array.from({ length: 1501 }, (_, i) => i + 1));
  assert.deepEqual(checkLog(file), { problems: [], entries: 1501, lines: 1501, passes: 0, first: 1, last: 1501, ...log.info() });
});

test("changed, missing, moved or broken entries show", (t) => {
  const file = scratch(t);
  write(file, 6);
  const raw = linesOf(file);
  const problemsWith = (lines: string[]): string[] => {
    fs.writeFileSync(file, lines.join("\n") + "\n");
    return checkLog(file).problems;
  };
  const unfollowed = (n: number) => `entry ${n} doesn't follow the entry before it`;
  const notJson = (n: number) => `entry ${n} isn't JSON`;

  assert.deepEqual(problemsWith(raw), []);
  assert.deepEqual(problemsWith(raw.map((r, i) => (i === 2 ? r.replace("number 2", "number two") : r))), [unfollowed(4)]);
  assert.deepEqual(problemsWith(raw.toSpliced(3, 1)), [unfollowed(4)]);
  assert.deepEqual(problemsWith(raw.slice(1)), [unfollowed(1)]);
  assert.deepEqual(problemsWith(raw.toSpliced(1, 2, raw[2] ?? "", raw[1] ?? "")), [unfollowed(2), unfollowed(3), unfollowed(4)]);
  for (const broken of ["not json", "null", "7", '"text"', ""]) assert.deepEqual(problemsWith(raw.toSpliced(2, 0, broken)), [notJson(3), unfollowed(4)], broken);
  assert.deepEqual(problemsWith(raw.toSpliced(2, 0, "[1]")), [unfollowed(3), unfollowed(4)]);
});

test("only the fingerprint gives away a change to the last entry", (t) => {
  const file = scratch(t);
  const { bytes, head } = write(file, 6).info();
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("number 6", "number 9"));

  const changed = checkLog(file);

  assert.deepEqual([changed.problems, changed.bytes], [[], bytes]);
  assert.notEqual(changed.head, head);
});

test("empty logs have nothing in them and nothing wrong with them", (t) => {
  const file = scratch(t);
  fs.writeFileSync(file, "");

  assert.deepEqual(checkLog(file), { problems: [], entries: 0, lines: 0, passes: 0, first: null, last: null, bytes: 0, head: null });
  assert.deepEqual(new AppendLog(file).info(), { bytes: 0, head: null });
});

test("missing logs can't be checked or read", (t) => {
  const file = scratch(t);

  assert.throws(() => checkLog(file), { code: "ENOENT" });
  assert.throws(() => eachEntry(file, () => {}), { code: "ENOENT" });
});

test("asked for a log's end, reading starts at the first entry that begins after that point", (t) => {
  const file = scratch(t);
  write(file, 3);
  const lastBytes = Buffer.byteLength(linesOf(file).at(-1) ?? "") + 1;
  const readFrom = (tail: number): unknown[] => {
    const read: unknown[] = [];
    eachEntry(file, (entry) => read.push(entry.n), tail);
    return read;
  };

  assert.deepEqual(readFrom(lastBytes + 1), [3]);
  assert.deepEqual(readFrom(lastBytes), []);
  assert.deepEqual(readFrom(0), []);
  assert.deepEqual(readFrom(MIB), [undefined, 1, 2, 3]);
});

test("what isn't an entry is passed over", (t) => {
  const file = scratch(t);
  fs.writeFileSync(file, 'not json\nnull\n7\n\n{"n":1}\n{"n":2');
  const read: unknown[] = [];

  eachEntry(file, (entry) => read.push(entry.n));

  assert.deepEqual(read, [1]);
});

test("altering any one byte of a log shows, as a problem or as another fingerprint", (t) => {
  const file = scratch(t);
  write(file, 3);
  const whole = fs.readFileSync(file);
  const { head } = checkLog(file);
  for (let at = 0; at < whole.length; at++) {
    const altered = Buffer.from(whole);
    altered.writeUInt8(altered.readUInt8(at) ^ 1, at);
    fs.writeFileSync(file, altered);

    const found = checkLog(file);

    assert.ok(found.problems.length > 0 || found.head !== head, `byte ${at}`);
  }
});
