"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { OVERVIEW, readOverview } = require("../overview.ts");

const WIDTH = 960;
const WORDS_AT = 32 + 96 + WIDTH * 4;

function headOfSession(bytes, words = 5) {
  const head = Buffer.alloc(bytes);
  if (bytes >= 52) head.writeUInt32LE(words, 48);
  return { data: [head.toString("base64"), "base64"] };
}

async function round({ newest = 100, head = headOfSession(128), width = WIDTH, turns = [], held = [], lineKeyRead = null, lane, sessions = ["story"], missing = [] } = {}) {
  const asked = [];
  const answer = ([method, params]) => {
    if (missing.includes(params[0])) return { error: { code: -32004 } };
    return { json: JSON.stringify(method === "getSlot" ? newest : method === "getMultipleAccounts" ? { value: [head] } : [method, params[0]]) };
  };
  const found = await readOverview({
    ask: async (calls) => {
      asked.push(...calls);
      return calls.map(answer);
    },
    info: { cast: sessions.map((session) => ({ session })), turns, lane },
    isKept: ([, [block]]) => held.includes(block),
    widthOfModel: async () => width,
    lineKeyRead,
  });
  const blocks = (detail) => asked.filter(([method, params]) => method === "getBlock" && params[1] === detail).map(([, [block]]) => block);
  const words = asked.filter(([method, params]) => method === "getAccountInfo" && params[1] !== OVERVIEW.owner).map(([, params]) => [params[1].dataSlice.offset, params[1].dataSlice.length]);
  return { found, asked, latest: blocks(OVERVIEW.light), ofLine: blocks(OVERVIEW.full), words };
}

test("the latest 60 blocks are read, and those held are not read again", async () => {
  const { latest, asked } = await round({ held: [41, 100] });

  assert.deepEqual(latest, Array.from({ length: 58 }, (_, i) => 42 + i));
  assert.deepEqual(asked.find(([method]) => method === "getBlocks"), ["getBlocks", [41, 100]]);
});

test("a chain younger than 60 blocks is read from its first block", async () => {
  assert.deepEqual((await round({ newest: 2 })).latest, [0, 1, 2]);
});

for (const [what, given, words] of [
  ["a head of 64 bytes and a known width", { head: headOfSession(64) }, [[WORDS_AT, 10]]],
  ["a head of 63 bytes", { head: headOfSession(63) }, []],
  ["no head", { head: null }, []],
  ["a model whose width nobody can tell", { width: null }, []],
  ["the chain's models", { lane: true }, []],
  ["a conversation for each character", { sessions: ["story", "other"] }, []],
]) {
  test(`with ${what} the words so far are ${words.length ? "read" : "left out"}`, async () => {
    assert.deepEqual((await round(given)).words, words);
  });
}

test("the newest line's blocks are read whole, once", async () => {
  const turns = [{ slots: [7, 9] }];
  const first = await round({ turns });
  const second = await round({ turns, lineKeyRead: first.found.lineKey });

  assert.deepEqual([first.ofLine, second.ofLine], [[7, 8, 9], []]);
});

test("a line with a block not made yet is read again on the next round", async () => {
  const { found } = await round({ turns: [{ slots: [7, 9] }], missing: [9] });

  assert.equal(found.lineKey, null);
});

test("nothing is found when the node gives no block number", async () => {
  const found = await readOverview({ ask: async (calls) => calls.map(() => ({ error: { code: -32005 } })), info: { cast: [{ session: "story" }], turns: [] }, isKept: () => false, widthOfModel: async () => WIDTH, lineKeyRead: null });

  assert.equal(found, null);
});
