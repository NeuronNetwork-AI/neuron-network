"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { OVERVIEW } = require("./overview.ts");
const { keyOf, Reads } = require("./reads.ts");

const MODEL = "model";
const STORY = "story";
const DIM = 960;
const modelHead = () => {
  const b = Buffer.alloc(96 + 64);
  b.writeUInt32LE(1, 12);
  b.writeUInt32LE(DIM, 96 + 4);
  return b.toString("base64");
};
const sessionHead = (n) => {
  const b = Buffer.alloc(128);
  b.writeUInt32LE(n, 32 + 16);
  return b.toString("base64");
};

function setup({ lane = undefined, sessions = [STORY, STORY, STORY, STORY], info = null } = {}) {
  const clock = { t: 1_000_000 };
  const chain = { tip: 1000, words: 40, node: {}, asked: [], batches: [], down: false, gate: null, turn: [990, 993] };
  const said = (value) => ({ json: JSON.stringify(value) });
  const one = ([method, params]) => {
    if (method === "getSlot") return said(chain.tip);
    if (method === "getBlocks") return said(Array.from({ length: params[1] - params[0] + 1 }, (_, i) => params[0] + i));
    if (method === "getBlock") return params[0] > chain.tip ? { error: { code: -32004, message: "Block not available" } } : said({ blockTime: params[0], how: params[1].transactionDetails });
    if (method === "getMultipleAccounts") return said({ value: params[0].map(() => ({ data: [sessionHead(chain.words), "base64"] })) });
    if (method === "getAccountInfo") return said({ value: { data: [params[0] === MODEL ? modelHead() : "", "base64"] } });
    if (method === "getTransaction") return said(params[0] === "known" ? { slot: 5 } : null);
    return said(method);
  };
  const reads = new Reads({
    ask: async (calls) => {
      chain.asked.push(...calls.map((c) => keyOf(c)));
      chain.batches.push(calls.length);
      if (chain.gate) await chain.gate;
      if (chain.down) throw new Error("no answer");
      return calls.map(one);
    },
    node: () => chain.node,
    info: info ?? (() => ({ model: MODEL, parts: ["part2"], cast: sessions.map((session) => ({ session })), turns: chain.turn ? [{ slots: chain.turn }] : [], lane })),
    now: () => clock.t,
  });
  return { reads, chain, clock };
}
async function overview(reads) {
  const said = [];
  const ask = async (...calls) => {
    const got = await reads.answer(calls);
    said.push(...got);
    return got.map((r) => (r.json ? JSON.parse(r.json) : null));
  };
  const [slot, heads] = await ask(["getSlot", [OVERVIEW.slot]], ["getMultipleAccounts", [[STORY, STORY, STORY, STORY], OVERVIEW.head]], ...Array.from({ length: 4 }, () => ["getSignaturesForAddress", [STORY, OVERVIEW.newest]]));
  await ask(["getAccountInfo", [STORY, OVERVIEW.owner]]);
  const [slots] = await ask(["getBlocks", [slot - 59, slot]]);
  await ask(...slots.map((s) => ["getBlock", [s, OVERVIEW.light]]));
  const n = Buffer.from(heads.value[0].data[0], "base64").readUInt32LE(48);
  await ask(["getAccountInfo", [STORY, { encoding: "base64", dataSlice: { offset: 32 + 96 + DIM * 4, length: n * 2 } }]]);
  await ask(...[990, 991, 992, 993].map((s) => ["getBlock", [s, OVERVIEW.full]]));
  return said;
}

test("once it is warm, the overview costs the node nothing", async () => {
  const { reads, chain } = setup();
  await reads.readAhead();
  chain.asked.length = 0;
  const said = await overview(reads);
  assert.deepEqual(chain.asked, []);
  assert.ok(said.every((r) => r.json));
  assert.equal(reads.stats().ready, true);
});

test("a later round reads only the new blocks, and a line's blocks once", async () => {
  const { reads, chain } = setup();
  await reads.readAhead();
  chain.asked.length = 0;
  chain.tip += 3;
  await reads.readAhead();
  assert.deepEqual(chain.asked.filter((k) => k.startsWith("getBlock ")), [1001, 1002, 1003].map((s) => keyOf(["getBlock", [s, OVERVIEW.light]])));
});

test("a line whose last blocks aren't made yet is finished on a later round", async () => {
  const { reads, chain } = setup();
  chain.turn = [998, 1002];
  const fullBlocksOfARound = async () => {
    chain.asked.length = 0;
    await reads.readAhead();
    return chain.asked.filter((k) => k.includes('"full"'));
  };
  const full = (...slots) => slots.map((s) => keyOf(["getBlock", [s, OVERVIEW.full]]));
  assert.deepEqual(await fullBlocksOfARound(), full(998, 999, 1000, 1001, 1002));
  chain.tip = 1002;
  assert.deepEqual(await fullBlocksOfARound(), full(1001, 1002));
  assert.deepEqual(await fullBlocksOfARound(), []);
});

test("what is held costs a fifth, rounded up", async () => {
  const { reads } = setup();
  const blocks = (n) => Array.from({ length: n }, (_, i) => ["getBlock", [900 + i, OVERVIEW.full]]);
  await reads.answer(blocks(25));
  assert.deepEqual([0, 1, 5, 6, 25].map((n) => reads.cost(blocks(n))), [0, 1, 1, 2, 5]);
});

test("a block number out of date costs a whole call again, and the blocks beside it don't", async () => {
  const { reads, clock } = setup();
  const calls = [["getSlot", [OVERVIEW.slot]], ...Array.from({ length: 9 }, (_, i) => ["getBlock", [1000 - i, OVERVIEW.light]])];
  assert.equal(reads.cost(calls), 10);
  await reads.readAhead();
  assert.equal(reads.cost(calls), 2);
  clock.t += 10_000;
  assert.equal(reads.cost(calls), 3);
});

test("health says ready for ten seconds after a round, and counts what came from memory", async () => {
  const { reads, clock } = setup();
  assert.deepEqual(reads.stats(), { ready: false, hits: 0, misses: 0, kept: 0, megabytes: 0 });
  await reads.answer([["getBlock", [7, OVERVIEW.full]], ["getSlot", []]]);
  await reads.answer([["getBlock", [7, OVERVIEW.full]]]);
  assert.deepEqual(reads.stats(), { ready: false, hits: 1, misses: 2, kept: 2, megabytes: 0 });
  await reads.readAhead();
  clock.t += 9_999;
  assert.equal(reads.stats().ready, true);
  clock.t += 1;
  assert.equal(reads.stats().ready, false);
});

test("the node is never asked for more than 25 things at a time", async () => {
  const { reads, chain } = setup();
  await reads.readAhead();
  assert.equal(Math.max(...chain.batches), 25);
});

test("what is read ahead is only true for a while, then the node is asked", async () => {
  const { reads, chain, clock } = setup();
  await reads.readAhead();
  chain.tip += 9;
  clock.t += 9_999;
  assert.equal((await reads.answer([["getSlot", [OVERVIEW.slot]]]))[0].json, "1000");
  clock.t += 1;
  assert.equal((await reads.answer([["getSlot", [OVERVIEW.slot]]]))[0].json, "1009");
});

test("blocks, transactions and the locked model are kept; balances only for a moment", async () => {
  const { reads, chain, clock } = setup();
  const calls = [["getBlock", [7, OVERVIEW.full]], ["getTransaction", ["known"]], ["getGenesisHash", []], ["getMultipleAccounts", [[MODEL, "part2"], OVERVIEW.head]], ["getAccountInfo", ["someone"]], ["getMultipleAccounts", [[MODEL, "someone"]]]];
  await reads.answer(calls);
  clock.t += 999;
  await reads.answer(calls);
  assert.equal(chain.asked.length, 6);
  clock.t += 1;
  chain.asked.length = 0;
  await reads.answer(calls);
  assert.deepEqual(chain.asked, calls.slice(4).map((c) => keyOf(c)));
});

test("errors and empty answers are passed on and never kept", async () => {
  const { reads, chain } = setup();
  const calls = [["getBlock", [5000, OVERVIEW.full]], ["getTransaction", ["not yet"]]];
  for (let i = 0; i < 2; i++) {
    const [block, tx] = await reads.answer(calls);
    assert.equal(block.error.code, -32004);
    assert.equal(tx.json, "null");
  }
  assert.equal(chain.asked.length, 4);
});

test("two readers at the same moment share one read, and both hear of a failure", async () => {
  const { reads, chain } = setup();
  let open;
  chain.gate = new Promise((r) => { open = r; });
  const both = [reads.answer([["getSlot", []]]), reads.answer([["getSlot", []], ["getSlot", []]])];
  open();
  assert.deepEqual((await Promise.all(both)).flat(), [{ json: "1000" }, { json: "1000" }, { json: "1000" }]);
  assert.equal(chain.asked.length, 1);
  chain.down = true;
  const failed = [reads.answer([["getBlockHeight", []]]), reads.answer([["getBlockHeight", []]])];
  for (const f of failed) await assert.rejects(f);
  chain.down = false;
  assert.equal((await reads.answer([["getBlockHeight", []]]))[0].json, '"getBlockHeight"');
});

test("an answer the old node gave late isn't kept for the new one", async () => {
  const { reads, chain } = setup();
  let open;
  chain.gate = new Promise((r) => { open = r; });
  const block = [["getBlock", [3, OVERVIEW.full]]];
  const late = reads.answer(block);
  chain.node = {};
  open();
  assert.equal(JSON.parse((await late)[0].json).blockTime, 3);
  chain.asked.length = 0;
  await reads.answer(block);
  assert.equal(chain.asked.length, 1);
});

test("what the old node was still being asked isn't waited for once there is a new one", async () => {
  const { reads, chain } = setup();
  let open;
  chain.gate = new Promise((r) => { open = r; });
  const late = reads.answer([["getSlot", []]]);
  chain.node = {};
  chain.gate = null;
  chain.tip = 600;
  assert.equal((await reads.answer([["getSlot", []]]))[0].json, "600");
  open();
  await late;
});

test("a round the node restarted under leaves nothing behind, and the next one is whole", async () => {
  const { reads, chain } = setup();
  let open;
  chain.gate = new Promise((r) => { open = r; });
  const round = reads.readAhead();
  chain.node = {};
  open();
  await round;
  chain.gate = null;
  chain.tip = 600;
  assert.equal((await reads.answer([["getSlot", [OVERVIEW.slot]]]))[0].json, "600");
  chain.asked.length = 0;
  await reads.readAhead();
  assert.equal(chain.asked.filter((k) => k.includes('"signatures"')).length, 60);
});

for (const [what, sessions] of [["share a conversation", [STORY, STORY]], ["have one each", [STORY, "other"]]]) {
  test(`health doesn't say ready after a round the node restarted under, where the characters ${what}`, async () => {
    const { reads, chain } = setup({ sessions });
    let open;
    chain.gate = new Promise((r) => { open = r; });
    const round = reads.readAhead();
    chain.node = {};
    open();
    await round;

    assert.equal(reads.stats().ready, false);
  });
}

test("a round the node doesn't answer leaves what was read before in place", async () => {
  const { reads, chain, clock } = setup();
  await reads.readAhead();
  chain.down = true;
  clock.t += 9_999;
  await assert.rejects(reads.readAhead());
  assert.equal((await reads.answer([["getSlot", [OVERVIEW.slot]]]))[0].json, "1000");
  assert.equal(reads.stats().ready, true);
});

test("a reader is told, not left waiting, when it isn't known what runs here", async () => {
  const { reads } = setup({ info: () => { throw new Error("the chain is starting"); } });
  await assert.rejects(reads.answer([["getAccountInfo", ["someone"]]]), /starting/);
});

const TEXT = (calls) => calls.filter((k) => k.includes('"offset":3968'));
const FULL = (calls) => calls.filter((k) => k.includes('"full"'));
for (const [what, given, text, full] of [
  ["one conversation, the words so far and the newest line", {}, 1, 4],
  ["a conversation each, the newest line alone", { sessions: [STORY, "other"] }, 0, 4],
  ["the chain's models, neither", { lane: { models: 1 } }, 0, 0],
]) {
  test(`where the characters share ${what} is read ahead`, async () => {
    const { reads, chain } = setup(given);
    await reads.readAhead();
    assert.deepEqual([TEXT(chain.asked).length, FULL(chain.asked).length], [text, full]);
  });
}

test("the explorer still asks for what is read ahead of it", () => {
  assert.deepEqual(OVERVIEW, {
    slot: { commitment: "confirmed" },
    head: { encoding: "base64", dataSlice: { offset: 0, length: 96 + 32 * 63 + 64 } },
    owner: { encoding: "base64", dataSlice: { offset: 0, length: 32 } },
    newest: { limit: 1 },
    light: { transactionDetails: "signatures", rewards: false, maxSupportedTransactionVersion: 1 },
    full: { encoding: "json", transactionDetails: "full", rewards: false, maxSupportedTransactionVersion: 1 },
  });
  const page = fs.readFileSync(path.join(__dirname, "../../site/explorer/explorer.js"), "utf8");
  for (const asks of [
    'const HEAD = { encoding: "base64", dataSlice: { offset: 0, length: 96 + 32 * 63 + 64 } };',
    "const MAX_TX_VERSION = 1;",
    '["getSlot", [{ commitment: "confirmed" }]]',
    '["getMultipleAccounts", [info.cast.map((c) => c.session), HEAD]]',
    '["getSignaturesForAddress", [c.session, { limit: 1 }]]',
    '[info.cast[0].session, { encoding: "base64", dataSlice: { offset: 0, length: 32 } }]',
    'rpc("getBlocks", [Math.max(0, slot - n + 1), slot])',
    "recentBlocks(read.slot, 60, my)",
    '["getBlock", [s, { transactionDetails: "signatures", rewards: false, maxSupportedTransactionVersion: MAX_TX_VERSION }]]',
    '["getBlock", [s, { encoding: "json", transactionDetails: "full", rewards: false, maxSupportedTransactionVersion: MAX_TX_VERSION }]]',
    '[sess, { encoding: "base64", dataSlice: { offset: 32 + align8(96 + cfg.dim * 4), length: n * 2 } }]',
  ]) assert.ok(page.includes(asks), `the explorer no longer asks ${asks}: change OVERVIEW in apps/api/explorer/overview.ts with it`);
});
