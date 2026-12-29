import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { lendersWho } from "../../tests/fixtures/lenders.ts";
import { served } from "../../tests/fixtures/served.ts";
import { passOf } from "../../tests/fixtures/signed-in.ts";
import { Lending } from "../lending.ts";
import { LINKS_FILE } from "../node-files.ts";
import { passWork } from "../../sync/work-calls.ts";

const CHAIN = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
const NODE = "http://node.invalid";

type GateWord = { v: number; genesis: string; at: number; call: { passing: string[] } };

function lendingWith(t: TestContext, links: string) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "lending-edges-"));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dataDir, LINKS_FILE), links);
  const clock = { ms: 1_800_000_000_000 };
  const posted: GateWord[] = [];
  const lending = new Lending({
    site: "https://neuronnetwork.dev",
    dataDir,
    chances: 3,
    holders: lendersWho(() => true),
    access: { of: () => "gated" },
    chain: () => CHAIN,
    key: Keypair.generate(),
    now: () => clock.ms,
    fetch: async (_url, { body }) => {
      posted.push(JSON.parse(body.split("\n")[1] ?? ""));
      return { ok: true, status: 200 };
    },
  });
  return { lending, clock, posted, dataDir };
}

for (const [what, links] of [["cut short", '{"1111'], ["a list", "[]"], ["null", "null"]] as const) {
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
  const { status, body } = await ask("POST", "/feed/operators/mine", { body: JSON.stringify({ pass: passOf(lending, Keypair.generate()) }) });

  assert.deepEqual([status, body.error], [500, "read"]);
  assert.equal(JSON.stringify(body).includes(dataDir), false);
  assert.match(logged.join(), /^lending: a wallet's machines can't be read \(/);
});

test("a link of 2,048 bytes is passed on, one byte more is refused, and the gate's word never gets through", async (t) => {
  const server = http.createServer((req, res) => passWork(req, res, "http://127.0.0.1:1"));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const post = async (call: string, bytes: number) => (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/sync/work/${call}`, { method: "POST", body: Buffer.alloc(bytes) })).status;

  const statuses = [await post("link", 2048), await post("link", 2049), await post("gate", 100)];

  assert.deepEqual(statuses, [502, 413, 404]);
});
