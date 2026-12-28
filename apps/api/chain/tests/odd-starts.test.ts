import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { Keypair } from "@solana/web3.js";
import { readSettings } from "../../settings/index.ts";
import { clientOf, MODEL, world } from "./fixtures/client.ts";
import { openChain } from "../index.ts";

const LIMIT = { timeout: 20_000 };
const [ADDS_MODELS, INVITER] = [Keypair.generate().publicKey, Keypair.generate().publicKey.toBase58()];
const RULES = { rules: { authority: ADDS_MODELS, maxPositions: 4096 } };
const RULES_SAID = `model lane: since block 11; a block's answers hold up to 4096 words; ${ADDS_MODELS.toBase58()} can add models`;

function placeOf(t: Pick<TestContext, "after">): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-odd-start-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function opened(work: string, { client = clientOf(world()), env = {} }: { client?: ReturnType<typeof clientOf>; env?: Record<string, string> }) {
  const said: string[] = [];
  const { chain: settings } = readSettings({ argv: ["--lane"], env: { TERMINAL_WORK: work, ...env } });
  const chain = await openChain({ settings, model: MODEL, voices: [], hasReaders: true, log: (line) => said.push(line), client });
  return { chain, said };
}

test("a keys' folder that others could read is closed to them", { ...LIMIT, skip: process.platform === "win32" && "Windows has no such modes" }, async (t) => {
  const work = placeOf(t);
  const keys = path.join(work, "keys");
  fs.mkdirSync(keys);
  fs.chmodSync(keys, 0o755);

  await opened(work, {});

  assert.equal(fs.statSync(keys).mode & 0o777, 0o700);
});

test("a lane whose rules are as asked, or nobody asked for others, says no wish came too late", LIMIT, async (t) => {
  for (const env of [{}, { LANE_AUTHORITY: ADDS_MODELS.toBase58(), LANE_MAX_POSITIONS: "4096" }]) {
    const { said } = await opened(placeOf(t), { client: clientOf(world(RULES)), env });

    assert.deepEqual(said.slice(1), [RULES_SAID]);
  }
});

test("a lane that only takes invitations says it has no operator's key yet, and who changes that", LIMIT, async (t) => {
  const { said } = await opened(placeOf(t), { client: clientOf(world(RULES)), env: { LANE_INVITE_KEY: INVITER } });

  assert.equal(said.at(-1), `model lane: operators' machines write answers under no key yet, and ${INVITER} changes the list; this node writes beside them`);
});

test("a node that comes up without the story's model stops the start, and says so", LIMIT, async (t) => {
  const client = clientOf(world());
  const empty = { ...client, startLocalNode: async (...given: Parameters<typeof client.startLocalNode>) => ({ ...(await client.startLocalNode(...given)), models: [] }) };

  await assert.rejects(opened(placeOf(t), { client: empty }), { message: "the chain started without the story's model" });
});

test("a restart starts no second node until the first has let go of the chain's files", LIMIT, async (t) => {
  const told = world();
  const { chain } = await opened(placeOf(t), { client: clientOf(told) });
  let end = (): void => {};
  Object.assign(chain.now.node, { done: new Promise<void>((resolve) => (end = resolve)) });
  const starts = (): number => told.steps.filter((step) => step === "start the node").length;

  const restarted = chain.restart();
  await new Promise((resolve) => setTimeout(resolve, 50));
  const before = starts();
  end();
  await restarted;

  assert.deepEqual([before, starts()], [1, 2]);
});
