"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { joinStatus, writers } = require("./writers.cjs");

const KEY = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const FOURTEEN_DAYS = 1_209_600;

function dataDir(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "writers-limits-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, value] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  return dir;
}

test("a request to join still shows as waiting fourteen days after it was made", (t) => {
  const dir = dataDir(t, { "lane-requests.json": { [KEY]: 1000 } });

  assert.equal(joinStatus(dir, [], KEY, 1000 + FOURTEEN_DAYS), "waiting");
});

test("a request to join a second older than fourteen days shows as not known", (t) => {
  const dir = dataDir(t, { "lane-requests.json": { [KEY]: 1000 } });

  assert.equal(joinStatus(dir, [], KEY, 1001 + FOURTEEN_DAYS), "unknown");
});

test("a list of invited keys that holds something other than keys gives way to the first list", (t) => {
  const dir = dataDir(t, { "lane-invited.json": { keys: [7] } });
  t.mock.method(console, "error", () => {});

  assert.deepEqual(writers(dir, [KEY], 3).map((w) => w.key), [KEY]);
});
