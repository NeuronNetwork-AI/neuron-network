import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { joining } from "../machines.ts";

const KEY = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const OTHER = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const WALLET = "GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB";
const NOON_SECS = 1796990400;
const FOURTEEN_DAYS = 1_209_600;
const linked = { wallet: WALLET, at: NOON_SECS, letIn: false };

function dataDir(t: TestContext, files: Record<string, unknown>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "joining-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, value] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  return dir;
}
const steps = (dir: string, first: string[] = []) => joining({ dataDir: dir, first, now: NOON_SECS }).map((m) => [m.key, m.step]);

test("a machine that asked to join and was then linked is joining once, as linked", (t) => {
  const dir = dataDir(t, { "lane-links.json": { [KEY]: linked }, "lane-requests.json": { [KEY]: NOON_SECS } });

  assert.deepEqual(steps(dir), [[KEY, "linked"]]);
});

test("a linked machine the service started with on its list isn't joining", (t) => {
  const dir = dataDir(t, { "lane-links.json": { [KEY]: linked, [OTHER]: linked } });

  assert.deepEqual(steps(dir, [KEY]), [[OTHER, "linked"]]);
});

test("a machine whose request to join ran out isn't joining", (t) => {
  const dir = dataDir(t, { "lane-requests.json": { [KEY]: NOON_SECS - FOURTEEN_DAYS - 1, [OTHER]: NOON_SECS - FOURTEEN_DAYS } });

  assert.deepEqual(steps(dir), [[OTHER, "asked"]]);
});

test("a linked machine that was let in and then taken off the list isn't joining", (t) => {
  const dir = dataDir(t, { "lane-links.json": { [KEY]: { ...linked, letIn: true }, [OTHER]: linked } });

  assert.deepEqual(steps(dir), [[OTHER, "linked"]]);
});

test("with no machine linked or asking, nobody is joining", (t) => {
  assert.deepEqual(steps(dataDir(t, {})), []);
});
