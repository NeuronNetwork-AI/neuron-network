import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { Transcript, check, each } from "./index.ts";

const HERE = import.meta.dirname;
const ON_CHAIN_CONFIG = path.join(HERE, "../../../tsconfig.json");
const FIXTURE = path.join(HERE, "fixtures/written-by-the-first-version.jsonl");
const FIXTURE_HASHES = [
  "6f27f592b72b30b1e68545e8f092493c6453419b194f1dbd13d0ddd424eb379e",
  "8faf57847ce8e5fefe5eb9d63d3eca8bc420d0a3ff8ee91055cc169b37ec3409",
  "60ae9392484d5801090dacc4ca0bccc378a84c73a6c6d9b27384ae1ddf886dd0",
  "7de62937bd07c0a28f6a496b35e15f19d4354543629b6a29c52ba2e6252b881a",
  "a729f4f6f4411e73acb96f33f3df8f0482f1db9af405cbe53a06bc4784534683",
  "718498f3e1e0d346f998dafec3198545bedc4bdc8a3ad4abfb7890bea2e95775",
];
const FIXTURE_SIZE = { bytes: 935, head: "718498f3e1e0d346f998dafec3198545bedc4bdc8a3ad4abfb7890bea2e95775" };
const FIXTURE_ENTRIES = [
  { type: "start", chain: 1, system: "A story about Lily, Ben and Max." },
  { type: "line", n: 1, who: "lily", line: "The café was “open” 🌧\u2028in the \"rain\"." },
  { type: "pass", n: 2, who: "ben" },
  { type: "picks", lines: [{ n: 1, pick: "good" }], message: "Neuron Network\nsheet: 1" },
  { type: "visit", at: "2020-01-01T00:00:00.000Z", prev: "forged", why: undefined, lines: [] },
  { type: "line", n: 3, who: "max", line: "Woof!" },
];
const MIB = 1024 * 1024;
const NEWLINE = 10;

const sha256 = (bytes: string | Buffer): string => createHash("sha256").update(bytes).digest("hex");
const line = (n: number, text: string) => ({ type: "line", n, who: "lily", line: text });
const linesOf = (file: string): string[] => fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
const quiet = (t: TestContext) => t.mock.method(console, "error", () => {});

function scratch(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "append-log-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "story.jsonl");
}

function write(file: string, turns: number): Transcript {
  const log = new Transcript(file, () => Date.parse("2026-12-04T12:00:00.000Z"));
  log.add({ type: "start", chain: 1 });
  for (let n = 1; n <= turns; n++) log.add(n % 4 ? line(n, `Line number ${n}.`) : { type: "pass", n, who: "ben" });
  return log;
}

function secondsFrom(start: string): () => number {
  let now = Date.parse(start);
  return () => (now += 1000);
}

test("bytes written are those the server's logs already hold, so a copy made earlier still matches", (t) => {
  const file = scratch(t);
  const log = new Transcript(file, secondsFrom("2026-12-04T12:00:00.000Z"));

  const added = FIXTURE_ENTRIES.map((entry) => log.add(entry));

  assert.deepEqual(added, FIXTURE_ENTRIES.map(() => true));
  assert.equal(fs.readFileSync(file, "utf8"), fs.readFileSync(FIXTURE, "utf8"));
  assert.deepEqual(log.info(), FIXTURE_SIZE);
});

test("logs written by the first version open, check out and read back, and opening changes no byte", (t) => {
  const file = scratch(t);
  fs.copyFileSync(FIXTURE, file);
  const hashes: string[] = [];

  const info = new Transcript(file).info();
  each(file, (_, hash) => hashes.push(hash));

  assert.deepEqual(info, FIXTURE_SIZE);
  assert.deepEqual(hashes, FIXTURE_HASHES);
  assert.deepEqual(check(file), { problems: [], entries: 6, lines: 2, passes: 1, first: 1, last: 3, ...FIXTURE_SIZE });
  assert.equal(fs.readFileSync(file, "utf8"), fs.readFileSync(FIXTURE, "utf8"));
});

test("each entry names the one before it, and the last one's hash is the fingerprint", (t) => {
  const file = scratch(t);

  const log = write(file, 8);

  const raw = linesOf(file);
  assert.deepEqual(raw.map((r) => JSON.parse(r).prev), [null, ...raw.slice(0, -1).map(sha256)]);
  assert.deepEqual(log.info(), { bytes: fs.statSync(file).size, head: sha256(raw.at(-1) ?? "") });
  assert.deepEqual(check(file), { problems: [], entries: 9, lines: 6, passes: 2, first: 1, last: 7, ...log.info() });
});

test("a log that isn't there yet is made by its first entry, folders and all", (t) => {
  const file = path.join(path.dirname(scratch(t)), "deeper", "story.jsonl");
  const log = new Transcript(file);
  const empty = log.info();

  const added = log.add(line(1, "Hello."));

  assert.deepEqual(empty, { bytes: 0, head: null });
  assert.equal(added, true);
  assert.equal(check(file).lines, 1);
});

test("restarting carries on from the last entry", (t) => {
  const file = scratch(t);
  const before = write(file, 3).info();

  const again = new Transcript(file);
  const opened = again.info();
  again.add(line(4, "And then it rained."));

  assert.deepEqual(opened, before);
  assert.deepEqual(check(file), { problems: [], entries: 5, lines: 4, passes: 0, first: 1, last: 4, ...again.info() });
});

test("stopped at any byte of a write, a log keeps every whole entry and drops only the part after them", (t) => {
  const file = scratch(t);
  const whole = fs.readFileSync(FIXTURE);
  for (let size = 0; size <= whole.length; size++) {
    fs.writeFileSync(file, whole.subarray(0, size));
    const kept = whole.subarray(0, size).lastIndexOf(NEWLINE) + 1;
    const count = whole.subarray(0, kept).filter((byte) => byte === NEWLINE).length;

    const info = new Transcript(file).info();

    assert.deepEqual(info, { bytes: kept, head: FIXTURE_HASHES[count - 1] ?? null }, `cut at ${size}`);
    assert.ok(fs.readFileSync(file).equals(whole.subarray(0, kept)), `cut at ${size}`);
  }
});

test("after a part is dropped the log carries on, and a copy that ends in one is reported", (t) => {
  const file = scratch(t);
  write(file, 3);
  fs.appendFileSync(file, '{"at":"2026-12-04T12:00:05.000Z","type":"line","n":4,"li');
  const torn = check(file);

  new Transcript(file).add(line(4, "The cat came back."));

  assert.deepEqual([torn.problems, torn.entries], [["the copy ends in the middle of an entry"], 4]);
  assert.deepEqual([check(file).problems, check(file).entries], [[], 5]);
});

test("whole lines that aren't entries are never dropped, and the next entry names the last of them", (t) => {
  const file = scratch(t);
  for (const [text, last] of [["{\"n\":1}\nnot json\n", "not json"], ["\n", ""], ["\n\n", ""], ["null\n", "null"]] as const) {
    fs.writeFileSync(file, text);

    const log = new Transcript(file, () => 0);
    log.add({ n: 2 });

    assert.equal(fs.readFileSync(file, "utf8"), `${text}{"at":"1970-01-01T00:00:00.000Z","n":2,"prev":"${sha256(last)}"}\n`);
  }
});

test("long logs are opened from their end, wherever the last entries fall around the last MiB", (t) => {
  const file = scratch(t);
  const first = '{"n":1}\n';
  for (const length of [MIB - 2, MIB - 1, MIB, MIB + 1, 3 * MIB]) {
    const last = "y".repeat(length - 1);
    for (const torn of [0, 1, MIB, MIB + 1]) {
      const kept = `${first}${last}\n`;
      fs.writeFileSync(file, kept + "z".repeat(torn));

      const info = new Transcript(file).info();

      assert.deepEqual(info, { bytes: kept.length, head: sha256(last) }, `${length} bytes, then ${torn} torn`);
      assert.equal(fs.readFileSync(file, "utf8") === kept, true, `${length} bytes, then ${torn} torn`);
    }
  }
});

test("reading a log longer than one part finds every entry and the same fingerprint", (t) => {
  const file = scratch(t);
  const log = new Transcript(file);
  for (let n = 1; n <= 1500; n++) log.add(line(n, "x".repeat(700 + (n % 97))));
  log.add(line(1501, "y".repeat(MIB + 5000)));
  const read: unknown[] = [];

  each(file, (entry) => read.push(entry.n));

  assert.deepEqual(read, Array.from({ length: 1501 }, (_, i) => i + 1));
  assert.deepEqual(check(file), { problems: [], entries: 1501, lines: 1501, passes: 0, first: 1, last: 1501, ...log.info() });
});

test("an entry that can't be written is left out, and the next follows the last that was", (t) => {
  if (process.getuid?.() === 0) return t.skip("root can write to a read-only file");
  const told = quiet(t);
  const file = scratch(t);
  const log = write(file, 2);
  const before = log.info();
  fs.chmodSync(file, 0o444);

  const added = log.add(line(3, "Nobody will read this."));
  const after = log.info();
  fs.chmodSync(file, 0o644);
  log.add(line(4, "This one is kept."));

  assert.equal(added, false);
  assert.deepEqual(after, before);
  assert.match(String(told.mock.calls[0]?.arguments[0]), /^couldn't add to .*story\.jsonl: EACCES/);
  assert.deepEqual([check(file).problems, check(file).entries, check(file).last], [[], 4, 4]);
});

test("without a folder to write in, an entry is refused and the log stays empty", (t) => {
  quiet(t);
  const notAFolder = scratch(t);
  fs.writeFileSync(notAFolder, "kept");
  const log = new Transcript(path.join(notAFolder, "story.jsonl"));

  const added = log.add(line(1, "Nowhere to go."));

  assert.equal(added, false);
  assert.deepEqual(log.info(), { bytes: 0, head: null });
  assert.equal(fs.readFileSync(notAFolder, "utf8"), "kept");
});

test("full disk: the part of an entry that got written is taken back out, and the next one follows", (t) => {
  const file = scratch(t);
  const before = write(file, 2).info();
  const script = `
    import { Transcript } from "./index.ts";
    const log = new Transcript(process.argv[1], () => 0);
    const cut = log.add({ n: 3, text: "x".repeat(4096) });
    const after = log.info();
    console.log(JSON.stringify({ cut, after, next: log.add({ n: 4 }) }));
  `;
  const limited = ["-c", 'ulimit -f 1 && exec "$0" "$@"', process.execPath, "--input-type=module", "-e", script, file];

  const { stdout, stderr } = spawnSync("bash", limited, { cwd: HERE, encoding: "utf8" });

  assert.match(stderr, /couldn't add to .*story\.jsonl: EFBIG/);
  assert.deepEqual(JSON.parse(stdout), { cut: false, after: before, next: true });
  assert.deepEqual([check(file).problems, check(file).entries], [[], 4]);
});

test("changed, missing, moved or broken entries show", (t) => {
  const file = scratch(t);
  write(file, 6);
  const raw = linesOf(file);
  const problemsWith = (lines: string[]): string[] => {
    fs.writeFileSync(file, lines.join("\n") + "\n");
    return check(file).problems;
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

  const changed = check(file);

  assert.deepEqual([changed.problems, changed.bytes], [[], bytes]);
  assert.notEqual(changed.head, head);
});

test("empty logs have nothing in them and nothing wrong with them", (t) => {
  const file = scratch(t);
  fs.writeFileSync(file, "");

  assert.deepEqual(check(file), { problems: [], entries: 0, lines: 0, passes: 0, first: null, last: null, bytes: 0, head: null });
  assert.deepEqual(new Transcript(file).info(), { bytes: 0, head: null });
});

test("missing logs can't be checked or read", (t) => {
  const file = scratch(t);

  assert.throws(() => check(file), { code: "ENOENT" });
  assert.throws(() => each(file, () => {}), { code: "ENOENT" });
});

test("asked for a log's end, reading starts at the first entry that begins after that point", (t) => {
  const file = scratch(t);
  write(file, 3);
  const lastBytes = Buffer.byteLength(linesOf(file).at(-1) ?? "") + 1;
  const readFrom = (tail: number): unknown[] => {
    const read: unknown[] = [];
    each(file, (entry) => read.push(entry.n), tail);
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

  each(file, (entry) => read.push(entry.n));

  assert.deepEqual(read, [1]);
});

test("ts-mocha, which runs the on-chain tests, loads the log and writes the same bytes", (t) => {
  const file = scratch(t);
  const script = `
    const { Transcript } = require("./index.ts");
    new Transcript(process.argv[1], () => Date.parse("2026-12-04T12:00:01.000Z")).add(JSON.parse(process.argv[2]));
  `;

  const { stderr } = spawnSync(process.execPath, ["-r", "ts-mocha", "-e", script, file, JSON.stringify(FIXTURE_ENTRIES[0])], { cwd: HERE, env: { ...process.env, TS_NODE_PROJECT: ON_CHAIN_CONFIG }, encoding: "utf8" });

  assert.equal(stderr, "");
  assert.equal(fs.readFileSync(file, "utf8"), fs.readFileSync(FIXTURE, "utf8").split("\n")[0] + "\n");
});
