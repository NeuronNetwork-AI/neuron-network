import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writers } from "../writers.ts";
import { joinStatus } from "../machines.ts";
import { STANDING_FILE, INVITED_FILE, REQUESTS_FILE, CARDS_FILE, REQUEST_KEEP_SECS } from "../node-files.ts";

const KEY_A = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const KEY_B = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const OTHER = "11111111111111111111111111111112";

function dataDirWith(standing: object | null): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "writers-"));
  if (standing) fs.writeFileSync(path.join(dir, STANDING_FILE), JSON.stringify(standing));
  return dir;
}

test("a listed key lists what the node counted for it", () => {
  const dir = dataDirWith({ [KEY_A]: { written: 12, late: 1, wrong: 0 } });
  assert.deepEqual(writers({ dataDir: dir, first: [KEY_A], chances: 3 }), [{ key: KEY_A, written: 12, late: 1, wrong: 0, out: false, cards: 0 }]);
});

test("a key shows the cards its machine last said it writes on, and none when the file can't be read", () => {
  const dir = dataDirWith({ [KEY_A]: { written: 3, late: 0, wrong: 0 } });
  fs.writeFileSync(path.join(dir, CARDS_FILE), JSON.stringify({ [KEY_A]: 4, [KEY_B]: "many" }));
  assert.deepEqual(writers({ dataDir: dir, first: [KEY_A, KEY_B], chances: 3 }).map((w) => [w.key, w.cards]), [[KEY_A, 4], [KEY_B, 0]]);
  fs.writeFileSync(path.join(dir, CARDS_FILE), "not json");
  assert.equal(writers({ dataDir: dir, first: [KEY_A], chances: 3 })[0]?.cards, 0);
});

test("a key shows its cards' memory as its machine last said it, and none that isn't a positive whole number of bytes", () => {
  const dir = dataDirWith({});
  const keys = [KEY_A, KEY_B, OTHER, "4", "5", "6", "7"];
  fs.writeFileSync(
    path.join(dir, CARDS_FILE),
    JSON.stringify({
      [KEY_A]: { cards: 3, cardBytes: 36 * 2 ** 30 },
      [KEY_B]: { cards: 1, cardBytes: 24 * 2 ** 30, shared: true },
      [OTHER]: 2,
      4: { cards: 2, cardBytes: -1 },
      5: { cards: 2, cardBytes: 2 ** 60 },
      6: { cards: 2, cardBytes: "lots", shared: true },
      7: { cards: 0, cardBytes: 8 * 2 ** 30 },
    }),
  );
  const shown = Object.fromEntries(writers({ dataDir: dir, first: keys, chances: 3 }).map(({ key, cards, cardBytes, shared }) => [key, { cards, cardBytes, shared }]));
  assert.deepEqual(shown, {
    [KEY_A]: { cards: 3, cardBytes: 36 * 2 ** 30, shared: false },
    [KEY_B]: { cards: 1, cardBytes: 24 * 2 ** 30, shared: true },
    [OTHER]: { cards: 2, cardBytes: undefined, shared: undefined },
    4: { cards: 2, cardBytes: undefined, shared: undefined },
    5: { cards: 2, cardBytes: undefined, shared: undefined },
    6: { cards: 2, cardBytes: undefined, shared: undefined },
    7: { cards: 0, cardBytes: undefined, shared: undefined },
  });
});

test("a listed key the node has no count for has written nothing yet", () => {
  const dir = dataDirWith(null);
  assert.deepEqual(writers({ dataDir: dir, first: [KEY_A], chances: 3 }), [{ key: KEY_A, written: 0, late: 0, wrong: 0, out: false, cards: 0 }]);
});

test("a key at its last chance is out", () => {
  const dir = dataDirWith({ [KEY_A]: { written: 4, late: 0, wrong: 3 } });
  assert.equal(writers({ dataDir: dir, first: [KEY_A], chances: 3 })[0]?.out, true);
});

test("a key with chances left is not out", () => {
  const dir = dataDirWith({ [KEY_A]: { written: 4, late: 0, wrong: 2 } });
  assert.equal(writers({ dataDir: dir, first: [KEY_A], chances: 3 })[0]?.out, false);
});

test("a counted key that is no longer listed is left out", () => {
  const dir = dataDirWith({ [KEY_A]: { written: 5, late: 0, wrong: 0 }, [KEY_B]: { written: 9, late: 0, wrong: 0 } });
  assert.deepEqual(writers({ dataDir: dir, first: [KEY_A], chances: 3 }).map((w) => w.key), [KEY_A]);
});

test("the key that wrote the most comes first", () => {
  const dir = dataDirWith({ [KEY_A]: { written: 2, late: 0, wrong: 0 }, [KEY_B]: { written: 9, late: 0, wrong: 0 } });
  assert.deepEqual(writers({ dataDir: dir, first: [KEY_A, KEY_B], chances: 3 }).map((w) => w.key), [KEY_B, KEY_A]);
});

test("a counts file that can't be read stops the list", () => {
  const dir = dataDirWith(null);
  fs.writeFileSync(path.join(dir, STANDING_FILE), "{ not json");
  assert.throws(() => writers({ dataDir: dir, first: [KEY_A], chances: 3 }), SyntaxError);
});

test("the list is the node's own once it keeps one, not the one the driver started with", () => {
  const dir = dataDirWith({ [KEY_A]: { written: 5, late: 0, wrong: 0 }, [KEY_B]: { written: 9, late: 0, wrong: 0 } });
  fs.writeFileSync(path.join(dir, INVITED_FILE), JSON.stringify([KEY_B]));
  assert.deepEqual(writers({ dataDir: dir, first: [KEY_A], chances: 3 }).map((w) => w.key), [KEY_B]);
});

test("a node that keeps an empty list lists no one", () => {
  const dir = dataDirWith(null);
  fs.writeFileSync(path.join(dir, INVITED_FILE), "[]");
  assert.deepEqual(writers({ dataDir: dir, first: [KEY_A], chances: 3 }), []);
});

test("a list file that can't be read doesn't fail the whole list: the start-up keys stand in", () => {
  const dir = dataDirWith({ [KEY_A]: { written: 5, late: 0, wrong: 0 } });
  fs.writeFileSync(path.join(dir, INVITED_FILE), "[\"7xK");
  const logged: string[] = [];
  const was = console.error;
  console.error = (...args: unknown[]) => logged.push(args.join(" "));
  try {
    assert.deepEqual(writers({ dataDir: dir, first: [KEY_A], chances: 3 }).map((w) => w.key), [KEY_A]);
  } finally {
    console.error = was;
  }
  assert.match(logged.join("\n"), /lane-invited\.json/);
});

test("a list file that holds the keys and the time of the last change is read", () => {
  const dir = dataDirWith({ [KEY_A]: { written: 5, late: 0, wrong: 0 }, [KEY_B]: { written: 9, late: 0, wrong: 0 } });
  fs.writeFileSync(path.join(dir, INVITED_FILE), JSON.stringify({ keys: [KEY_B], lastChangeAt: 5 }));
  assert.deepEqual(writers({ dataDir: dir, first: [KEY_A], chances: 3 }).map((w) => w.key), [KEY_B]);
});

test("an address is waiting, let in, or not known", () => {
  const dir = dataDirWith(null);
  fs.writeFileSync(path.join(dir, INVITED_FILE), JSON.stringify({ keys: [KEY_A], lastChangeAt: 5 }));
  fs.writeFileSync(path.join(dir, REQUESTS_FILE), JSON.stringify({ [KEY_B]: 100 }));
  assert.equal(joinStatus({ dataDir: dir, first: [], key: KEY_A }), "invited");
  assert.equal(joinStatus({ dataDir: dir, first: [], key: KEY_B, now: 100 }), "waiting");
  assert.equal(joinStatus({ dataDir: dir, first: [], key: OTHER, now: 100 }), "unknown");
});

test("with no files yet, the keys the driver started with are let in and nobody waits", () => {
  const dir = dataDirWith(null);
  assert.equal(joinStatus({ dataDir: dir, first: [KEY_A], key: KEY_A }), "invited");
  assert.equal(joinStatus({ dataDir: dir, first: [KEY_A], key: KEY_B }), "unknown");
});

test("a key let in is not waiting even if its request is still in the file", () => {
  const dir = dataDirWith(null);
  fs.writeFileSync(path.join(dir, INVITED_FILE), JSON.stringify({ keys: [KEY_B], lastChangeAt: 5 }));
  fs.writeFileSync(path.join(dir, REQUESTS_FILE), JSON.stringify({ [KEY_B]: 100 }));
  assert.equal(joinStatus({ dataDir: dir, first: [], key: KEY_B }), "invited");
});

test("a requests file that can't be read leaves nobody waiting", () => {
  const dir = dataDirWith(null);
  fs.writeFileSync(path.join(dir, REQUESTS_FILE), "{");
  const log = console.error;
  console.error = () => {};
  try {
    assert.equal(joinStatus({ dataDir: dir, first: [], key: KEY_B }), "unknown");
  } finally {
    console.error = log;
  }
});

test("a request kept past its time is not shown as waiting", () => {
  const dir = dataDirWith(null);
  fs.writeFileSync(path.join(dir, REQUESTS_FILE), JSON.stringify({ [KEY_B]: 100 }));
  assert.equal(joinStatus({ dataDir: dir, first: [], key: KEY_B, now: 100 + REQUEST_KEEP_SECS }), "waiting");
  assert.equal(joinStatus({ dataDir: dir, first: [], key: KEY_B, now: 100 + REQUEST_KEEP_SECS + 1 }), "unknown");
});
