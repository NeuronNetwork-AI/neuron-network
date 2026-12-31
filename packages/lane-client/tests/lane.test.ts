// node --test packages/lane-client/tests/lane.test.ts
//
// lane.ts against a real neuron-node with the model lane and stories260K: a conversation is
// opened and asked in one transaction, its words stream in before the answer lands, and the
// calls the story and readers' terminals make (append, rewind, restart, attach, close) do on
// the lane what they do on the Step path. And a chain that has been running without the lane
// takes it on, keeps everything it had, and gets another model while it runs (`neuron-node
// model`). Skipped without the node, the CLI or the weights.
import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadInfo, Tokenizer, startLocalNode, Llm, CHAIN, REPO, StorySession } from "../../model-client/index.ts";
import type { ChatModel, LocalNode, NodeLane } from "../../model-client/index.ts";
import { LaneSession, DONE, conversationAddress } from "../lane.ts";
import type { Done } from "../lane.ts";
import { found } from "../../../tests/shared/found.ts";

type LaneModels = { live: { model: string; liveSlot: number; length: number }[]; announced: unknown[]; authority: string | null };
import { execFileSync } from "node:child_process";
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js";

const NODE_BIN = process.env.NEURON_NODE_BIN || path.join(CHAIN, "target/release/neuron-node");
const PROGRAM = path.join(CHAIN, "target/deploy/neuron_llm_rollup.so");
const BLOB = path.join(REPO, "packages/model/weights/stories260K.nllm");
const missing = [NODE_BIN, PROGRAM, BLOB, path.join(REPO, "packages/model/target/release/neuron-llm")].filter((f) => !fs.existsSync(f));

async function joinWhileWaiting(ask: () => Promise<unknown>, attach: () => Promise<LaneSession>) {
  for (let tries = 0; tries < 10; tries++) {
    await ask();
    const client = await attach();
    try {
      return { client, reply: await client.run() };
    } catch (e) {
      if ((e as Error).message !== "lane: nothing asked") throw e;
      assert.ok(client.stop);
      client.stop();
    }
  }
  throw new Error("every answer landed before a second client could join");
}

test("a conversation on the model lane: asked, streamed, answered, carried on and closed", { skip: missing.length ? `missing ${missing.join(", ")}` : false, timeout: 180_000 }, async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-lane-js-"));
  const node = await startLocalNode({ work, programSo: PROGRAM, blockTimeMs: 50, models: [{ path: BLOB }], lane: true });
  try {
    assert.strictEqual(found(node.genesis.upgrades).model_lane, 0);
    const info = loadInfo(256);
    const tok = new Tokenizer(info);
    const llm = new Llm(node.connection, node.payer, node.program, info, { maxTxBytes: 64 * 1024, pollMs: 25 });
    const model = { address: found(node.models[0]), info: { max_seq: 256 }, vocab: tok.vocab };
    const greedy = { temp: 0 };
    const prompt = tok.encode("Once upon a time, there was a little dog");

    const s = await LaneSession.create(llm, model, { prompt, maxNew: 24, sampling: greedy, id: 7 });
    assert.ok(s.session.equals(conversationAddress(node.payer.publicKey, 7n)));
    assert.strictEqual((await s.read()).nPrompt, prompt.length);
    const streamed: number[] = [];
    const r = await s.run({ onTokens: (t) => streamed.push(...t) });
    assert.ok(r.tokens.length > 0 && r.tokens.length <= 24, `${r.tokens.length} tokens`);
    assert.deepStrictEqual(streamed, r.tokens);
    assert.ok(r.early > 0, "no word came before the answer");
    assert.ok(([DONE.ended, DONE.limit] as Done[]).includes(r.done));
    assert.strictEqual(r.sent, 1);
    assert.ok(r.slots[1] > r.slots[0], `asked at ${r.slots[0]}, answered at ${r.slots[1]}`);
    let st = await s.read();
    assert.deepStrictEqual(st.tokens, [...prompt, ...r.tokens]);
    assert.strictEqual(st.nPrompt, prompt.length);
    assert.ok(!st.waiting && st.done === r.done);
    assert.ok(s.text(r.tokens).length > 0);

    const more = tok.encode(" The dog", false);
    await s.append(more, 8);
    const r2 = await s.run();
    st = await s.read();
    assert.deepStrictEqual(st.tokens, [...prompt, ...r.tokens, ...more, ...r2.tokens]);

    await s.rewind(prompt.length - 1);
    await s.append(prompt.slice(-1), 24);
    const again = await s.run();
    assert.deepStrictEqual(again.tokens, r.tokens);

    const other = await LaneSession.attach(llm, model, s.session);
    const { client: waiting, reply: r3 } = await joinWhileWaiting(() => other.append(tok.encode(" Then", false), 4), () => LaneSession.attach(llm, model, s.session));
    assert.ok(r3.tokens.length > 0);
    assert.deepStrictEqual((await waiting.read()).tokens.slice(-r3.tokens.length), r3.tokens);

    const fresh = tok.encode("The sun was hot");
    await s.restart({ prompt: fresh, maxNew: 6 });
    const r4 = await s.run();
    assert.deepStrictEqual((await s.read()).tokens, [...fresh, ...r4.tokens]);

    await assert.rejects(LaneSession.create(llm, model, { prompt, maxNew: 4, capacity: prompt.length, id: 8 }), /full/);
    assert.strictEqual(await node.connection.getAccountInfo(conversationAddress(node.payer.publicKey, 8n)), null);

    await s.close();
    await assert.rejects(s.read(), /no conversation/);
  } finally {
    node.stop();
    await node.done;
    fs.rmSync(work, { recursive: true, force: true });
  }
});

/** `getLaneModels`, as the node gives it. */
async function laneModels(url: string): Promise<LaneModels> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLaneModels", params: [] }) });
  const { result, error } = (await r.json()) as { result: { value: LaneModels }; error?: { message: string } };
  if (error) throw new Error(error.message);
  return result.value;
}

test("a chain made without the lane takes it on, and then another model, without starting again", { skip: missing.length ? `missing ${missing.join(", ")}` : false, timeout: 180_000 }, async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-upgrade-js-"));
  const boot = (lane: NodeLane | null) => startLocalNode({ work, programSo: PROGRAM, blockTimeMs: 50, models: [{ path: BLOB }], keep: true, storage: { snapshot_every_slots: 1000, snapshots_keep: 2, archive_max_bytes: 0 }, lane });
  const info = loadInfo(256);
  const tok = new Tokenizer(info);
  const prompt = tok.encode("Once upon a time, there was a little dog");
  const words = async (node: LocalNode, address: PublicKey, id: number) => {
    const llm = new Llm(node.connection, node.payer, node.program, info, { maxTxBytes: 64 * 1024, pollMs: 25 });
    const s = await LaneSession.create(llm, { address, info: { max_seq: 256 }, vocab: tok.vocab }, { prompt, maxNew: 24, sampling: { temp: 0 }, id });
    return { address: s.session, tokens: (await s.run()).tokens };
  };
  let node = await boot(null);
  try {
    const first = node.genesis.genesis_blockhash;
    const someone = Keypair.generate().publicKey;
    // (Looked for, not subscribed to: web3.js would go on looking for a node that has stopped.)
    const sender = new Llm(node.connection, node.payer, node.program, info, { pollMs: 25 });
    const [paid] = await sender.sendAll([() => [[SystemProgram.transfer({ fromPubkey: node.payer.publicKey, toPubkey: someone, lamports: 5_000_000 })], []]], "a payment");
    assert.strictEqual(node.laneFrom, null);
    await assert.rejects(laneModels(node.url), /lane/);
    const before = await node.connection.getSlot();
    node.stop();
    await node.done;

    // The same chain, with the lane from its next block and what it had before.
    const authority = node.payer.publicKey.toBase58();
    node = await boot({ authority });
    assert.ok(!node.fresh && found(node.laneFrom) > before, `from ${node.laneFrom}, after ${before}`);
    assert.strictEqual(node.genesis.genesis_blockhash, first);
    assert.strictEqual(await node.connection.getBalance(someone), 5_000_000);
    assert.ok(await node.connection.getTransaction(found(paid), { maxSupportedTransactionVersion: 0 }));
    const old = await words(node, found(node.models[0]), 1);
    assert.ok(old.tokens.length > 5);

    // Another model, of the same shape with other weights: its file put in place, announced.
    const second = path.join(work, "second.nllm");
    const blob = fs.readFileSync(BLOB);
    for (let i = blob.length >> 2; i < (blob.length * 3) / 4; i += 97) blob[i]! ^= 4;
    fs.writeFileSync(second, blob);
    const cli = (...args: string[]) => execFileSync(NODE_BIN, ["model", ...args], { env: { ...process.env, RUST_LOG: "warn" } }).toString();
    const address = found(found(/^address\s+(\S+)$/m.exec(cli("show", second)))[1]);
    assert.match(cli("place", second, "--data-dir", path.join(work, "data")), /placed at/);
    const from = (await node.connection.getSlot()) + 10;
    assert.match(cli("announce", second, "--from-slot", String(from), "--authority", path.join(work, "payer.json"), "--rpc", node.url), new RegExp(`announced\\s+from slot ${from}`));
    let listed: LaneModels;
    for (const t0 = Date.now(); ; await new Promise((r) => setTimeout(r, 100))) {
      listed = await laneModels(node.url);
      if (listed.live.length === 2) break;
      assert.ok(Date.now() - t0 < 60_000, JSON.stringify(listed));
    }
    const added = found(listed.live.find((m) => m.model === address));
    assert.ok(added.liveSlot >= from && added.length === blob.length && !listed.announced.length);
    assert.strictEqual(listed.authority, authority);
    const fresh = await words(node, new PublicKey(address), 2);
    assert.ok(fresh.tokens.length > 5);
    assert.notDeepStrictEqual(fresh.tokens, old.tokens);
    // Announced already: refused, in words.
    assert.throws(() => cli("announce", second, "--from-slot", String(from + 1000), "--authority", path.join(work, "payer.json"), "--rpc", node.url));
    node.stop();
    await node.done;

    // A later run that doesn't ask for the lane goes on with the same chain, which keeps it.
    node = await boot(null);
    assert.ok(!node.fresh && node.laneFrom !== null);
    assert.strictEqual((await laneModels(node.url)).live.length, 2);
    // What a run on the lane left isn't taken for a session of the Step path.
    const here = new Llm(node.connection, node.payer, node.program, info, { maxTxBytes: 64 * 1024 });
    await assert.rejects(new StorySession(here, { program: node.program, info } as unknown as ChatModel, fresh.address, []).read(), /no session/);
  } finally {
    node.stop();
    await node.done;
    fs.rmSync(work, { recursive: true, force: true });
  }
});
