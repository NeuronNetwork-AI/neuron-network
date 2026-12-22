// node --test apps/terminal/explorer/reads.test.cjs
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { Reads, OVERVIEW, HOLD_MS, MOMENT_MS, KEEP_BYTES } = require("./reads.cjs");

const MODEL = "model";
const STORY = "story";
const DIM = 960;
/** The model's head as the LLM program keeps it (one part) and a session's, `n` word pieces in. */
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

/** A chain at block 1,000 whose node counts what it is asked, and a clock the test moves. */
function setup() {
  const clock = { t: 1_000_000 };
  const chain = { tip: 1000, words: 40, node: {}, asked: [], down: false, gate: null, turn: [990, 993] };
  const one = ({ method, params }) => {
    if (method === "getSlot") return { result: chain.tip };
    if (method === "getBlocks") return { result: Array.from({ length: params[1] - params[0] + 1 }, (_, i) => params[0] + i) };
    if (method === "getBlock") return params[0] > chain.tip ? { error: { code: -32004, message: "Block not available" } } : { result: { blockTime: params[0], how: params[1].transactionDetails } };
    if (method === "getMultipleAccounts") return { result: { value: params[0].map(() => ({ data: [sessionHead(chain.words), "base64"] })) } };
    if (method === "getAccountInfo") return { result: { value: params[0] === "nobody" ? null : { data: [params[0] === MODEL ? modelHead() : "", "base64"] } } };
    if (method === "getTransaction") return { result: params[0] === "known" ? { slot: 5 } : null };
    return { result: method };
  };
  const reads = new Reads({
    ask: async (calls) => {
      chain.asked.push(...calls.map((c) => Reads.key(c.method, c.params)));
      if (chain.gate) await chain.gate;
      if (chain.down) throw new Error("no answer");
      return calls.map((c) => ({ id: c.id, ...one(c) }));
    },
    node: () => chain.node,
    info: () => ({ model: MODEL, parts: ["part2"], cast: Array.from({ length: 4 }, () => ({ session: STORY })), turns: chain.turn ? [{ slots: chain.turn }] : [] }),
    now: () => clock.t,
  });
  return { reads, chain, clock };
}
/** The calls the explorer's overview makes, in its order. */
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
  await reads.warm();
  chain.asked.length = 0;
  const said = await overview(reads);
  assert.deepEqual(chain.asked, []);
  assert.ok(said.every((r) => r.json));
  assert.equal(reads.stats().ready, true);
});

test("a later round reads only the new blocks, and a line's blocks once", async () => {
  const { reads, chain } = setup();
  await reads.warm();
  chain.asked.length = 0;
  chain.tip += 3;
  await reads.warm();
  assert.deepEqual(chain.asked.filter((k) => k.startsWith("getBlock ")), [1001, 1002, 1003].map((s) => Reads.key("getBlock", [s, OVERVIEW.light])));
});

test("a line whose last blocks aren't made yet is finished on a later round", async () => {
  const { reads, chain } = setup();
  chain.turn = [998, 1002];
  await reads.warm();
  assert.equal(reads.turn, null);
  chain.tip = 1002;
  chain.asked.length = 0;
  await reads.warm();
  assert.equal(reads.turn, "998,1002");
  const full = chain.asked.filter((k) => k.includes('"full"'));
  assert.deepEqual(full, [1001, 1002].map((s) => Reads.key("getBlock", [s, OVERVIEW.full])));
});

test("what is held costs a reader a fifth", async () => {
  const { reads, clock } = setup();
  const calls = [["getSlot", [OVERVIEW.slot]], ...Array.from({ length: 9 }, (_, i) => ["getBlock", [1000 - i, OVERVIEW.light]])];
  assert.equal(reads.cost(calls), 10);
  await reads.warm();
  assert.equal(reads.cost(calls), 2);
  clock.t += HOLD_MS;
  assert.equal(reads.cost(calls), 3); // the block number is out of date, the blocks are not
});

test("what is read ahead is only true for a while, then the node is asked", async () => {
  const { reads, chain, clock } = setup();
  await reads.warm();
  chain.tip += 9;
  clock.t += HOLD_MS - 1;
  assert.equal((await reads.answer([["getSlot", [OVERVIEW.slot]]]))[0].json, "1000");
  clock.t += 1;
  assert.equal((await reads.answer([["getSlot", [OVERVIEW.slot]]]))[0].json, "1009");
});

test("blocks, transactions and the locked model are kept; balances only for a moment", async () => {
  const { reads, chain, clock } = setup();
  const calls = [["getBlock", [7, OVERVIEW.full]], ["getTransaction", ["known"]], ["getMultipleAccounts", [[MODEL, "part2"], OVERVIEW.head]], ["getAccountInfo", ["someone"]], ["getMultipleAccounts", [[MODEL, "someone"]]]];
  await reads.answer(calls);
  await reads.answer(calls);
  assert.equal(chain.asked.length, 5);
  clock.t += MOMENT_MS;
  chain.asked.length = 0;
  await reads.answer(calls);
  assert.deepEqual(chain.asked, calls.slice(3).map((c) => Reads.key(...c)));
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

test("a restarted node starts with nothing remembered", async () => {
  const { reads, chain } = setup();
  await reads.warm();
  let open;
  chain.gate = new Promise((r) => { open = r; });
  const late = reads.answer([["getBlock", [3, OVERVIEW.full]]]);
  const round = reads.warm();
  chain.node = {};
  chain.tip = 600;
  assert.equal(reads.stats().kept > 0, true);
  open();
  await late;
  await assert.rejects(round);
  chain.gate = null;
  assert.equal((await reads.answer([["getSlot", [OVERVIEW.slot]]]))[0].json, "600");
  chain.asked.length = 0;
  await reads.answer([["getBlock", [3, OVERVIEW.full]]]);
  assert.equal(chain.asked.length, 1, "the old node's block isn't kept for the new one");
});

test("it holds no more than its share of memory, the least used gone first", async () => {
  const { reads } = setup();
  const big = "x".repeat(1024 * 1024);
  for (let i = 0; i < 40; i++) {
    reads.put(`k${i}`, big, Infinity);
    reads.get("k0");
  }
  assert.ok(reads.bytes <= KEEP_BYTES);
  assert.ok(reads.get("k0") && reads.get("k39"));
  assert.equal(reads.get("k1"), null);
  reads.put("huge", "x".repeat(3 * 1024 * 1024), Infinity);
  assert.equal(reads.get("huge"), null);
});

test("the explorer still asks for what is read ahead of it", () => {
  const page = fs.readFileSync(path.join(__dirname, "../../../site/explorer/explorer.js"), "utf8");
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
  ]) assert.ok(page.includes(asks), `the explorer no longer asks ${asks}: change OVERVIEW in apps/terminal/explorer/reads.cjs with it`);
});

test("an account's largest number goes out as the node gave it", async () => {
  const told = '{"data":["","base64"],"rentEpoch":18446744073709551615,"space":0}';
  const reads = new Reads({ ask: async (calls) => calls.map((c) => ({ id: c.id, result: JSON.parse(told) })), node: () => 1, info: () => ({ model: MODEL }) });
  const [{ json }] = await reads.answer([["getAccountInfo", ["somebody"]]]);
  assert.equal(json, told);
});
