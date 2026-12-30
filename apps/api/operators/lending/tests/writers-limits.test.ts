import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { joinStatus } from "../machines.ts";
import { writers } from "../writers.ts";

const KEY = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const FOURTEEN_DAYS = 1_209_600;

function dataDir(t: TestContext, files: Record<string, unknown>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "writers-limits-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, value] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  return dir;
}

test("a request to join still shows as waiting fourteen days after it was made", (t) => {
  const dir = dataDir(t, { "lane-requests.json": { [KEY]: 1000 } });

  assert.equal(joinStatus({ dataDir: dir, first: [], key: KEY, now: 1000 + FOURTEEN_DAYS }), "waiting");
});

test("a request to join a second older than fourteen days shows as not known", (t) => {
  const dir = dataDir(t, { "lane-requests.json": { [KEY]: 1000 } });

  assert.equal(joinStatus({ dataDir: dir, first: [], key: KEY, now: 1001 + FOURTEEN_DAYS }), "unknown");
});

test("a list of invited keys that holds something other than keys gives way to the first list", (t) => {
  const dir = dataDir(t, { "lane-invited.json": { keys: [7] } });
  t.mock.method(console, "error", () => {});

  assert.deepEqual(writers({ dataDir: dir, first: [KEY], chances: 3 }).map((w) => w.key), [KEY]);
});

for (const [said, value] of [["less than none", -2], ["half a card", 1.5], ["a number in quotes", "4"], ["nothing", null]]) {
  test(`a machine recorded with ${said} is listed with no cards`, (t) => {
    const dir = dataDir(t, { "lane-cards.json": { [KEY]: value } });

    assert.equal(writers({ dataDir: dir, first: [KEY], chances: 3 })[0]?.cards, 0);
  });
}

test("a cards file that holds no machines at all lists each machine with no cards", (t) => {
  const dir = dataDir(t, { "lane-cards.json": null });

  assert.equal(writers({ dataDir: dir, first: [KEY], chances: 3 })[0]?.cards, 0);
});

test("a machine that is out keeps the cards it said it has", (t) => {
  const dir = dataDir(t, { "lane-operators.json": { [KEY]: { written: 1, late: 0, wrong: 3 } }, "lane-cards.json": { [KEY]: 2 } });

  const [machine] = writers({ dataDir: dir, first: [KEY], chances: 3 });
  assert.ok(machine);

  assert.deepEqual([machine.out, machine.cards], [true, 2]);
});

for (const [said, kept] of [["half a byte", { cards: 2, cardBytes: 1.5 }], ["no bytes", { cards: 2, cardBytes: 0 }], ["nothing", { cards: 2, cardBytes: null, shared: true }]]) {
  test(`a machine whose cards' memory is recorded as ${said} is listed with its cards alone`, (t) => {
    const dir = dataDir(t, { "lane-cards.json": { [KEY]: kept } });

    assert.deepEqual(writers({ dataDir: dir, first: [KEY], chances: 3 }), [{ key: KEY, written: 0, late: 0, wrong: 0, out: false, cards: 2 }]);
  });
}

test("a machine's cards are said to share its memory only when its record says exactly that", (t) => {
  const dir = dataDir(t, { "lane-cards.json": { [KEY]: { cards: 2, cardBytes: 1024, shared: "yes" } } });

  const [machine] = writers({ dataDir: dir, first: [KEY], chances: 3 });
  assert.ok(machine);

  assert.deepEqual([machine.cardBytes, machine.shared], [1024, false]);
});

for (const [said, kept] of [["a list", [4]], ["memory and no count", { cardBytes: 1024 }], ["a count in quotes", { cards: "4", cardBytes: 1024 }]]) {
  test(`a machine recorded with ${said} is listed with no cards and no memory`, (t) => {
    const dir = dataDir(t, { "lane-cards.json": { [KEY]: kept } });

    const [machine] = writers({ dataDir: dir, first: [KEY], chances: 3 });
    assert.ok(machine);

    assert.deepEqual([machine.cards, "cardBytes" in machine], [0, false]);
  });
}
