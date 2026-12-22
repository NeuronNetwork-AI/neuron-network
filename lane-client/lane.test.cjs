// node --test lane-client/lane.test.cjs
//
// lane.cjs against a real neuron-node with the model lane and stories260K: a conversation is
// opened and asked in one transaction, its words stream in before the answer lands, and the
// calls the story and readers' terminals make (append, rewind, restart, attach, close) do on
// the lane what they do on the Step path. And a chain that has been running without the lane
// takes it on, keeps everything it had, and gets another model while it runs (`neuron-node
// model`). Skipped without the node, the CLI or the weights.
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { loadInfo, Tokenizer, startLocalNode, Llm, ROLLUP, REPO } = require("../llm/chain.cjs");
const { LaneSession, DONE, conversationAddress } = require("./lane.cjs");
const { StorySession } = require("../llm/story.cjs");
const { execFileSync } = require("child_process");
const { Keypair, PublicKey, SystemProgram } = require("@solana/web3.js");

const NODE_BIN = process.env.NEURON_NODE_BIN || path.join(ROLLUP, "target/release/neuron-node");
const PROGRAM = path.join(ROLLUP, "target/deploy/neuron_llm_rollup.so");
const BLOB = path.join(REPO, "llm/weights/stories260K.nllm");
const missing = [NODE_BIN, PROGRAM, BLOB, path.join(REPO, "llm/target/release/neuron-llm")].filter((f) => !fs.existsSync(f));

test("a conversation on the model lane: asked, streamed, answered, carried on and closed", { skip: missing.length ? `missing ${missing.join(", ")}` : false, timeout: 180_000 }, async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-lane-js-"));
  const node = await startLocalNode({ work, programSo: PROGRAM, blockTimeMs: 50, models: [{ path: BLOB }], lane: true });
  try {
    assert.strictEqual(node.genesis.upgrades.model_lane, 0);
    const info = loadInfo(256);
    const tok = new Tokenizer(info);
    const llm = new Llm(node.connection, node.payer, node.program, info, { maxTxBytes: 64 * 1024, pollMs: 25 });
    const model = { address: node.models[0], info: { max_seq: 256 }, vocab: tok.vocab };
    const greedy = { temp: 0 };
    const prompt = tok.encode("Once upon a time, there was a little dog");

    // Opened and asked in one transaction; every word streamed comes before the answer, in
    // order, and is the answer.
    const s = await LaneSession.create(llm, model, { prompt, maxNew: 24, sampling: greedy, id: 7 });
    assert.ok(s.session.equals(conversationAddress(node.payer.publicKey, 7n)));
    assert.strictEqual((await s.read()).nPrompt, prompt.length);
    const streamed = [];
    const r = await s.run({ onTokens: (t) => streamed.push(...t) });
    assert.ok(r.tokens.length > 0 && r.tokens.length <= 24, `${r.tokens.length} tokens`);
    assert.deepStrictEqual(streamed, r.tokens);
    assert.ok(r.early > 0, "no word came before the answer");
    assert.ok([DONE.ended, DONE.limit].includes(r.done));
    assert.strictEqual(r.sent, 1);
    assert.ok(r.slots[1] > r.slots[0], `asked at ${r.slots[0]}, answered at ${r.slots[1]}`);
    let st = await s.read();
    assert.deepStrictEqual(st.tokens, [...prompt, ...r.tokens]);
    assert.strictEqual(st.nPrompt, prompt.length);
    assert.ok(!st.waiting && st.done === r.done);
    assert.ok(s.text(r.tokens).length > 0);

    // Carried on: the next turn's words after the answer.
    const more = tok.encode(" The dog", false);
    await s.append(more, 8);
    const r2 = await s.run();
    st = await s.read();
    assert.deepStrictEqual(st.tokens, [...prompt, ...r.tokens, ...more, ...r2.tokens]);

    // Taken back to the question, and asked again: greedy, so the same answer.
    await s.rewind(prompt.length - 1);
    await s.append(prompt.slice(-1), 24);
    const again = await s.run();
    assert.deepStrictEqual(again.tokens, r.tokens);

    // Another client attaches to the same conversation and carries on; one that attaches while
    // it waits takes the waiting request over.
    const other = await LaneSession.attach(llm, model, s.session);
    await other.append(tok.encode(" Then", false), 4);
    const waiting = await LaneSession.attach(llm, model, s.session);
    const r3 = await waiting.run();
    assert.ok(r3.tokens.length > 0);
    assert.deepStrictEqual((await waiting.read()).tokens.slice(-r3.tokens.length), r3.tokens);

    // Started over from another prompt.
    const fresh = tok.encode("The sun was hot");
    await s.restart({ prompt: fresh, maxNew: 6 });
    const r4 = await s.run();
    assert.deepStrictEqual((await s.read()).tokens, [...fresh, ...r4.tokens]);

    // No room left: refused here, before anything is sent.
    await assert.rejects(LaneSession.create(llm, model, { prompt, maxNew: 4, capacity: prompt.length, id: 8 }), /full/);
    assert.strictEqual(await node.connection.getAccountInfo(conversationAddress(node.payer.publicKey, 8n)), null);

    // Closed: its rent and balance go back to the payer.
    await s.close();
    await assert.rejects(s.read(), /no conversation/);
  } finally {
    node.stop();
    await node.done;
    fs.rmSync(work, { recursive: true, force: true });
  }
});

/** `getLaneModels`, as the node gives it. */
async function laneModels(url) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLaneModels", params: [] }) });
  const { result, error } = await r.json();
  if (error) throw new Error(error.message);
  return result.value;
}

test("a chain made without the lane takes it on, and then another model, without starting again", { skip: missing.length ? `missing ${missing.join(", ")}` : false, timeout: 180_000 }, async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-upgrade-js-"));
  const boot = (lane) => startLocalNode({ work, programSo: PROGRAM, blockTimeMs: 50, models: [{ path: BLOB }], keep: true, storage: { snapshot_every_slots: 1000, snapshots_keep: 2, archive_max_bytes: 0 }, lane });
  const info = loadInfo(256);
  const tok = new Tokenizer(info);
  const prompt = tok.encode("Once upon a time, there was a little dog");
  const words = async (node, address, id) => {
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
    assert.ok(!node.fresh && node.laneFrom > before, `from ${node.laneFrom}, after ${before}`);
    assert.strictEqual(node.genesis.genesis_blockhash, first);
    assert.strictEqual(await node.connection.getBalance(someone), 5_000_000);
    assert.ok(await node.connection.getTransaction(paid, { maxSupportedTransactionVersion: 0 }));
    const old = await words(node, node.models[0], 1);
    assert.ok(old.tokens.length > 5);

    // Another model, of the same shape with other weights: its file put in place, announced.
    const second = path.join(work, "second.nllm");
    const blob = fs.readFileSync(BLOB);
    for (let i = blob.length >> 2; i < (blob.length * 3) / 4; i += 97) blob[i] ^= 4;
    fs.writeFileSync(second, blob);
    const cli = (...args) => execFileSync(NODE_BIN, ["model", ...args], { env: { ...process.env, RUST_LOG: "warn" } }).toString();
    const address = /^address\s+(\S+)$/m.exec(cli("show", second))[1];
    assert.match(cli("place", second, "--data-dir", path.join(work, "data")), /placed at/);
    const from = (await node.connection.getSlot()) + 10;
    assert.match(cli("announce", second, "--from-slot", String(from), "--authority", path.join(work, "payer.json"), "--rpc", node.url), new RegExp(`announced\\s+from slot ${from}`));
    let listed;
    for (const t0 = Date.now(); ; await new Promise((r) => setTimeout(r, 100))) {
      listed = await laneModels(node.url);
      if (listed.live.length === 2) break;
      assert.ok(Date.now() - t0 < 60_000, JSON.stringify(listed));
    }
    const added = listed.live.find((m) => m.model === address);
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
    await assert.rejects(new StorySession(here, { program: node.program, info }, fresh.address, []).read(), /no session/);
  } finally {
    node.stop();
    await node.done;
    fs.rmSync(work, { recursive: true, force: true });
  }
});
