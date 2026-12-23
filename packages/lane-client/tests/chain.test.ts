import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { startLocalNode, CHAIN, REPO } from "../../model-client/index.ts";
import { Keypair, PublicKey } from "@solana/web3.js";
import { NeuronLane, Tokenizer } from "../index.ts";
import type { LaneError } from "../index.ts";
import { found } from "../../../tests/shared/found.ts";

const NODE_BIN = process.env.NEURON_NODE_BIN || path.join(CHAIN, "target/release/neuron-node");
const PROGRAM = path.join(CHAIN, "target/deploy/neuron_llm_rollup.so");
const BLOB = path.join(REPO, "packages/model/weights/stories260K.nllm");
const TOKENIZER = path.join(REPO, "packages/model/weights/tok512.bin");
const missing = [NODE_BIN, PROGRAM, BLOB, TOKENIZER].filter((f) => !fs.existsSync(f));

test("an app lists the models, asks one a question and ends the conversation", { skip: missing.length ? `missing ${missing.join(", ")}` : false, timeout: 180_000 }, async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-lane-pkg-"));
  const node = await startLocalNode({ work, programSo: PROGRAM, blockTimeMs: 50, models: [{ path: BLOB }], lane: true });
  const lane = new NeuronLane({ rpc: node.url, wallet: node.payer, tokenizer: Tokenizer.fromFile(TOKENIZER) });
  try {
    const models = await lane.models();
    assert.deepStrictEqual(models.map((m) => m.address), node.models.map(String));

    const conversation = await lane.open(found(models[0]).address, { sampling: { temp: 0 } });
    const streamed: string[] = [];
    const answer = await conversation.ask("Once upon a time, there was a little dog", { maxNew: 24, onText: (t) => streamed.push(t) });
    assert.ok(found(answer.text).length > 0);
    assert.strictEqual(streamed.join(""), answer.text);
    assert.strictEqual(answer.conversation, conversation.address);
    const block = await node.connection.getBlock(answer.slot, { maxSupportedTransactionVersion: 0 });
    assert.ok(block, `block ${answer.slot} is on the chain`);
    assert.ok(await node.connection.getSignatureStatus(found(answer.askSignature), { searchTransactionHistory: true }));

    const before = await node.connection.getBalance(node.payer.publicKey);
    const ended = await conversation.end();
    assert.ok(ended.returnedLamports > 0);
    assert.strictEqual(await node.connection.getAccountInfo(new PublicKey(found(answer.conversation))), null);
    assert.ok((await node.connection.getBalance(node.payer.publicKey)) > before);

    await assert.rejects(lane.open("11111111111111111111111111111111"), (e: LaneError) => e.code === "no-such-model");
    const poor = new NeuronLane({ rpc: node.url, wallet: Keypair.generate(), tokenizer: Tokenizer.fromFile(TOKENIZER) });
    const c2 = await poor.open(found(models[0]).address);
    await assert.rejects(c2.ask("hello", { maxNew: 4 }), (e: LaneError) => e.code === "not-enough-funds");
    poor.close();
  } finally {
    lane.close();
    node.stop();
    await node.done;
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test("the docs page's example runs as written", { skip: missing.length ? `missing ${missing.join(", ")}` : false, timeout: 180_000 }, async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-lane-example-"));
  const node = await startLocalNode({ work, programSo: PROGRAM, blockTimeMs: 50, models: [{ path: BLOB }], lane: true });
  try {
    const modules = path.join(work, "modules", "@neuron-network");
    fs.mkdirSync(modules, { recursive: true });
    fs.symlinkSync(path.join(import.meta.dirname, ".."), path.join(modules, "lane"));
    const out = execFileSync(process.execPath, [path.join(import.meta.dirname, "../examples/first-question.cjs")], {
      env: { ...process.env, NODE_PATH: [path.join(work, "modules"), path.join(REPO, "node_modules")].join(path.delimiter), NEURON_RPC: node.url, NEURON_TOKENIZER: TOKENIZER },
      timeout: 120_000,
    }).toString();
    assert.match(out, /conversation [1-9A-HJ-NP-Za-km-z]{32,44}, written in block \d+/);
    assert.match(out, /\d+ lamports came back/);
  } finally {
    node.stop();
    await node.done;
    fs.rmSync(work, { recursive: true, force: true });
  }
});
