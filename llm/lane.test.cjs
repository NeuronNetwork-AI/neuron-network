// node --test llm/lane.test.cjs
//
// lane.cjs against a real neuron-node with the model lane and stories260K: a conversation is
// opened and asked in one transaction, its words stream in before the answer lands, and the
// calls the story and readers' terminals make (append, rewind, restart, attach, close) do on
// the lane what they do on the Step path. Skipped without the node, the CLI or the weights.
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { loadInfo, Tokenizer, startLocalNode, Llm, ROLLUP, REPO } = require("./chain.cjs");
const { LaneSession, DONE, conversationAddress } = require("./lane.cjs");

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
