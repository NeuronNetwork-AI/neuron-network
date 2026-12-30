import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { Keypair, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { readSettings } from "../../settings/index.ts";
import { clientOf, MODEL, ON_CHAIN, PAYER, world } from "./fixtures/client.ts";
import type { World } from "./fixtures/client.ts";
import { dataDirOf, openChain, readModel } from "../index.ts";

const LIMIT = { timeout: 20_000 };
const [OPERATOR, ADDS_MODELS] = [Keypair.generate().publicKey, Keypair.generate().publicKey];

function placeOf(t: Pick<TestContext, "after">): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-chain-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

type Given = { told?: World; args?: string[]; env?: Record<string, string>; hasReaders?: boolean; voices?: string[] };
async function opened(work: string, { told = world(), args = [], env = {}, hasReaders = true, voices = ["ben"] }: Given = {}) {
  const said: string[] = [];
  const { chain: settings } = readSettings({ argv: args, env: { TERMINAL_WORK: work, ...env } });
  const chain = await openChain({ settings, model: MODEL, voices, hasReaders, log: (line) => said.push(line), client: clientOf(told) });
  return { chain, said, told, settings };
}

const keysIn = (work: string): string[] => fs.readdirSync(path.join(work, "keys")).sort();

test("a chain opens with its node, the key that writes and the model it holds", LIMIT, async (t) => {
  const { chain, settings } = await opened(placeOf(t));

  assert.deepEqual([chain.url, chain.genesis, chain.now.keys], ["http://node.test/1", "genesis 1", null]);
  assert.equal(chain.now.llm.payer, PAYER);
  assert.equal(chain.now.model.address, ON_CHAIN);
  assert.equal(dataDirOf(settings), path.join(settings.work, "data"));
});

test("a restart waits for the node to end, starts it as before, and shows the new one from then on", LIMIT, async (t) => {
  const { chain, told } = await opened(placeOf(t), { args: ["--keep-chain"] });

  await chain.restart();

  assert.deepEqual(told.steps, ["start the node", "stop the node", "start the node"]);
  assert.deepEqual(told.started[1], told.started[0]);
  assert.deepEqual([chain.url, chain.genesis], ["http://node.test/2", "genesis 2"]);
});

test("a restart keeps every key the chain made, and gives the readers' key the new node", LIMIT, async (t) => {
  const work = placeOf(t);
  const { chain } = await opened(work, { args: ["--keep-chain", "--lane", "--post-quantum-keys"] });
  const [before, readers] = [keysIn(work).map((name) => fs.readFileSync(path.join(work, "keys", name), "utf8")), chain.now.chatsLlm.payer.publicKey];

  await chain.restart();

  assert.deepEqual(keysIn(work).map((name) => fs.readFileSync(path.join(work, "keys", name), "utf8")), before);
  assert.deepEqual(chain.now.chatsLlm.payer.publicKey, readers);
  assert.equal(chain.now.chatsLlm.connection, chain.now.node.connection);
});

test("a stop waits until the node has ended, and says so", LIMIT, async (t) => {
  const { chain, said } = await opened(placeOf(t));

  await chain.stopped();

  assert.deepEqual(said, ["the node stopped"]);
  assert.equal(chain.now.node.isRunning(), false);
});

test("a stop gives a node that never ends 25 seconds, and says it didn't stop", LIMIT, async (t) => {
  const { chain, said } = await opened(placeOf(t), { told: world({ stops: false }) });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let isOver = false;
  const stopped = chain.stopped().then(() => (isOver = true));

  t.mock.timers.tick(24_999);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(isOver, false);
  t.mock.timers.tick(1);
  await stopped;

  assert.deepEqual(said, ["the node didn't stop in time"]);
});

test("a stop of a chain whose node has ended already does nothing", LIMIT, async (t) => {
  const { chain, said, told } = await opened(placeOf(t));
  chain.stop();
  await chain.now.node.done;

  await chain.stopped();

  assert.deepEqual([told.steps, said], [["start the node", "stop the node"], []]);
});

test("readers' chats have a key of their own only on the lane, and only where readers may chat", LIMIT, async (t) => {
  for (const { args, hasReaders, isApart } of [{ args: ["--lane"], hasReaders: true, isApart: true }, { args: ["--lane"], hasReaders: false, isApart: false }, { args: [], hasReaders: true, isApart: false }]) {
    const { chain } = await opened(placeOf(t), { args, hasReaders });

    assert.equal(chain.now.chatsLlm !== chain.now.llm, isApart, `${args} ${hasReaders}`);
  }
});

test("the readers' key shares how the story's transactions are written and who pays for its Steps", LIMIT, async (t) => {
  const { chain } = await opened(placeOf(t), { args: ["--lane", "--post-quantum-keys"] });

  const { llm, chatsLlm } = chain.now;

  assert.deepEqual([chatsLlm.maxTxBytes, chatsLlm.pollMs, chatsLlm.stepPayer], [64 * 1024, 25, llm.stepPayer]);
  assert.equal(chatsLlm.pq, llm.pq);
  assert.notEqual(llm.stepPayer, llm.payer);
});

test("the readers' key is given SOL only when it is low", LIMIT, async (t) => {
  for (const [lamports, isFunded] of [[100 * LAMPORTS_PER_SOL - 1, true], [100 * LAMPORTS_PER_SOL, false]] as const) {
    const { told } = await opened(placeOf(t), { told: world({ lamports }), args: ["--lane"] });

    assert.equal(told.steps.includes("fund the key readers' chats are written under"), isFunded);
  }
});

test("post-quantum keys wait for the block their program comes with", LIMIT, async (t) => {
  const { told } = await opened(placeOf(t), { args: ["--post-quantum-keys"] });

  assert.equal(told.slot, 12);
});

test("a chain without the post-quantum program stops the start", LIMIT, async (t) => {
  await assert.rejects(opened(placeOf(t), { told: world({ hasProgram: false }), args: ["--post-quantum-keys"] }), /post-quantum keys start at slot 12 but their program isn't on the chain/);
});

test("a story key registered with another post-quantum key than its file's stops the start", LIMIT, async (t) => {
  const told = world({ registered: new Map([[PAYER.publicKey.toBase58(), Buffer.alloc(32, 9)]]) });
  const work = placeOf(t);

  await assert.rejects(opened(work, { told, args: ["--post-quantum-keys"] }), /story\.pq\.json is missing\. The chain requires that key/);

  assert.deepEqual(keysIn(work), []);
});

test("the keys' folder and every key in it are the owner's alone", LIMIT, async (t) => {
  const work = placeOf(t);
  await opened(work, { args: ["--lane", "--post-quantum-keys"] });

  const dir = path.join(work, "keys");
  assert.deepEqual(keysIn(work), ["chats.json", "chats.pq.json", "steps.json", "story.pq.json", "voice-ben.json", "voice-ben.pq.json"]);
  assert.deepEqual([dir, ...keysIn(work).map((name) => path.join(dir, name))].map((file) => fs.statSync(file).mode & 0o077), Array.from({ length: 7 }, () => 0));
});

test("the lane says its rules, and which wishes came too late", LIMIT, async (t) => {
  const told = world({ rules: { authority: ADDS_MODELS, maxPositions: 4096 } });
  const wishes = { LANE_AUTHORITY: OPERATOR.toBase58(), LANE_MAX_POSITIONS: "2048", LANE_OPERATORS: OPERATOR.toBase58(), LANE_WRITE_HERE: "0" };

  const { said } = await opened(placeOf(t), { told, args: ["--lane"], env: wishes, hasReaders: false });

  assert.deepEqual(said, [
    `model lane: since block 11; a block's answers hold up to 4096 words; ${ADDS_MODELS.toBase58()} can add models`,
    `LANE_AUTHORITY (${OPERATOR.toBase58()}) does nothing: this chain's lane has its rules already`,
    "LANE_MAX_POSITIONS (2048) does nothing: this chain's lane has its rules already",
    `model lane: operators' machines write answers under ${OPERATOR.toBase58()}; this node writes none itself`,
  ]);
});

test("a key that adds models and can't be given SOL doesn't stop the start", LIMIT, async (t) => {
  const told = world({ rules: { authority: ADDS_MODELS, maxPositions: 4096 }, breaks: "fund the key that adds models" });

  const { said } = await opened(placeOf(t), { told, args: ["--lane"], hasReaders: false });

  assert.equal(said.at(-1), "couldn't put SOL on the key that adds models: fund the key that adds models was made to fail");
});

test("a model that can't be read says why and how to get it", () => {
  const missing = (): never => {
    throw new Error("no such weights");
  };

  assert.throws(() => readModel("smollm2-360m-instruct", missing), { message: "The story's model can't be read. no such weights\nIf it isn't here yet, get it once with:\n  NEURON_FETCH_SMOLLM2=1 npm run model:fetch\n  npm run model -- convert --hf smollm2-360m-instruct --ctx 2048" });
  assert.throws(() => readModel("qwen3-1.7b", missing), { message: "The story's model can't be read. no such weights\nIf it isn't here yet, get it once with:\n  npm run model -- convert --hf qwen3-1.7b --ctx 2048" });
});
