"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { Keypair } = require("@solana/web3.js");
const { served } = require("../../tests/fixtures/served.ts");
const { Lending } = require("../lending.ts");
const { LINKS_FILE } = require("../node-files.ts");
const { passWork } = require("../../sync/work-calls.ts");

const WALLET = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const CHAIN = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
const NODE = "http://node.invalid";

function lendingWith(t, links) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "lending-edges-"));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dataDir, LINKS_FILE), links);
  const clock = { ms: 1_800_000_000_000 };
  const posted = [];
  const lending = new Lending({
    dataDir,
    chances: 3,
    holders: { holding: async () => ({ ok: true }) },
    access: { of: () => "gated" },
    chain: () => CHAIN,
    key: Keypair.generate(),
    now: () => clock.ms,
    fetch: async (url, { body }) => {
      posted.push(JSON.parse(body.split("\n")[1]));
      return { ok: true };
    },
  });
  return { lending, clock, posted, dataDir };
}

for (const [what, links] of [["cut short", '{"1111'], ["a list", "[]"], ["null", "null"]]) {
  test(`with a links file that is ${what}, the gate tells the node nothing`, async (t) => {
    const { lending, posted } = lendingWith(t, links);

    const told = await lending.push(NODE);

    assert.deepEqual([told, posted], [false, []]);
  });
}

test("with no machine linked, the gate still speaks and lets no wallet lend", async (t) => {
  const { lending, posted } = lendingWith(t, "{}");

  const told = await lending.push(NODE);

  assert.equal(told, true);
  assert.deepEqual(posted, [{ v: 1, genesis: CHAIN, at: 1_800_000_000, call: { passing: [] } }]);
});

test("each word of the gate is later than the one before, in the same second and after the clock steps back", async (t) => {
  const { lending, clock, posted } = lendingWith(t, "{}");
  await lending.push(NODE);
  await lending.push(NODE);

  clock.ms -= 3_600_000;
  await lending.push(NODE);

  assert.deepEqual(posted.map((word) => word.at), [1_800_000_000, 1_800_000_001, 1_800_000_002]);
});

test("a wallet's machines that can't be read are answered 500 without saying where the file is, and the log says why", async (t) => {
  const { lending, dataDir } = lendingWith(t, "{ broken");

  const { ask, logged } = await served(t, { lending });
  const { status, body } = await ask("GET", `/feed/operators/mine?wallet=${WALLET}`);

  assert.deepEqual([status, body.error], [500, "read"]);
  assert.equal(JSON.stringify(body).includes(dataDir), false);
  assert.match(logged.join(), /^lending: a wallet's machines can't be read \(/);
});

test("a link of 2,048 bytes is passed on, one byte more is refused, and the gate's word never gets through", async (t) => {
  const server = http.createServer((req, res) => passWork(req, res, "http://127.0.0.1:1"));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const post = async (call, bytes) => (await fetch(`http://127.0.0.1:${server.address().port}/sync/work/${call}`, { method: "POST", body: Buffer.alloc(bytes) })).status;

  const statuses = [await post("link", 2048), await post("link", 2049), await post("gate", 100)];

  assert.deepEqual(statuses, [502, 413, 404]);
});
