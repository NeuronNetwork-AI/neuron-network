// node --test apps/terminal/models/models.test.cjs
//
// models.cjs: what the driver passes on from the key that adds models, and nothing from anybody
// else. The second half runs a real neuron-node with stories260K behind a small server that passes
// things on as terminal.cjs does, and adds a model to it with `neuron-node model` from outside:
// announced through /rpc, sent through /sync/upload/, live. Skipped without the node or the weights.
"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const { promisify } = require("util");
const { Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { loadInfo, startLocalNode, Llm, ROLLUP, REPO } = require("../../../llm/chain.cjs");
const { PROGRAM_ID } = require("../../../lane-client/lane.cjs");
const { Reads } = require("../../../llm/reads.cjs");
const { readRules, isNotice, sendNotice, fundAuthority, passUpload, UPLOAD, RULES } = require("./models.cjs");

const NODE_BIN = process.env.NEURON_NODE_BIN || path.join(ROLLUP, "target/release/neuron-node");
const PROGRAM = path.join(ROLLUP, "target/deploy/neuron_llm_rollup.so");
const BLOB = path.join(REPO, "llm/weights/stories260K.nllm");
const missing = [NODE_BIN, PROGRAM, BLOB, path.join(REPO, "llm/target/release/neuron-llm")].filter((f) => !fs.existsSync(f));

const BLOCKHASH = Keypair.generate().publicKey.toBase58();
const meta = (pubkey, isSigner, isWritable) => ({ pubkey, isSigner, isWritable });
/** An announcement (or with `retract` its taking back) as `neuron-node model` makes it. */
function notice(authority, { retract = false, data } = {}) {
  const record = Keypair.generate().publicKey;
  const keys = [meta(record, false, true), meta(authority, true, true), meta(RULES, false, false)];
  if (!retract) keys.push(meta(SystemProgram.programId, false, false));
  return new TransactionInstruction({ programId: PROGRAM_ID, keys, data: data || (retract ? Buffer.from([8]) : Buffer.concat([Buffer.from([7]), Buffer.alloc(64, 1)])) });
}
function signed(ixs, signers, blockhash = BLOCKHASH) {
  const tx = new Transaction({ feePayer: signers[0].publicKey, recentBlockhash: blockhash }).add(...ixs);
  tx.sign(...signers);
  return tx.serialize();
}

test("only an announcement, or its taking back, from the key that adds models is a notice", () => {
  const key = Keypair.generate();
  const other = Keypair.generate();
  const is = (ixs, signers = [key]) => isNotice(signed(ixs, signers), key.publicKey);
  assert.ok(is([notice(key.publicKey)]));
  assert.ok(is([notice(key.publicKey, { retract: true })]));

  // Somebody else's, or nobody's to give.
  assert.ok(!is([notice(other.publicKey)], [other]));
  assert.ok(!is([notice(key.publicKey)], [other, key]), "paid for by somebody else");
  assert.ok(!isNotice(signed([notice(key.publicKey)], [key]), null), "a chain where no key adds models");
  // The same key, for anything else.
  const pay = SystemProgram.transfer({ fromPubkey: key.publicKey, toPubkey: other.publicKey, lamports: 1 });
  assert.ok(!is([pay]));
  assert.ok(!is([notice(key.publicKey), pay]));
  assert.ok(!is([notice(key.publicKey), notice(key.publicKey)]));
  assert.ok(!is([notice(key.publicKey, { data: Buffer.concat([Buffer.from([9]), Buffer.alloc(32, 1)]) })]), "handing the key's right to another");
  assert.ok(!is([notice(key.publicKey, { data: Buffer.concat([Buffer.from([7]), Buffer.alloc(63, 1)]) })]), "too short");
  // A signature that isn't the key's, and bytes that aren't a transaction.
  const forged = Buffer.from(signed([notice(key.publicKey)], [key]));
  forged[10] ^= 1;
  assert.ok(!isNotice(forged, key.publicKey));
  assert.ok(!isNotice(Buffer.from("nothing"), key.publicKey));
  assert.ok(!isNotice(Buffer.alloc(0), key.publicKey));
});

test("only a model's address under /sync/upload/ is passed on", () => {
  const address = Keypair.generate().publicKey.toBase58();
  assert.ok(UPLOAD.test(`/sync/upload/${address}`));
  for (const url of ["/sync/upload/", `/sync/upload/${address}/..`, `/sync/upload/..%2f${address}`, `/sync/uploads/${address}`, `/x/sync/upload/${address}`, "/sync/blocks"]) assert.ok(!UPLOAD.test(url), url);
});

/** The parts of terminal.cjs's server that models.cjs is for, and lookups. */
function serve(node) {
  const seen = { sent: 0, pieces: 0 };
  const ask = async (calls) => (await fetch(node().url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(calls) })).json();
  const reads = new Reads({ ask, node, info: () => ({ model: null, parts: [] }) });
  const server = http.createServer(async (req, res) => {
    if (UPLOAD.test(req.url.split("?")[0])) {
      if (req.method === "POST") seen.pieces += 1;
      return passUpload(req, res, node().url);
    }
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const call = JSON.parse(Buffer.concat(chunks).toString());
    res.writeHead(200, { "content-type": "application/json" });
    const id = JSON.stringify(call.id);
    if (call.method === "sendTransaction") {
      seen.sent += 1;
      return res.end(JSON.stringify({ jsonrpc: "2.0", id: call.id, ...(await sendNotice(node().connection, call.params)) }));
    }
    const [a] = await reads.answer([[call.method, call.params]]);
    res.end(`{"jsonrpc":"2.0","id":${id},${a.error ? `"error":${JSON.stringify(a.error)}` : `"result":${a.json}`}}`);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, seen, url: `http://127.0.0.1:${server.address().port}` })));
}

test("a model is added from outside by the key that adds models, and by nobody else", { skip: missing.length ? `missing ${missing.join(", ")}` : false, timeout: 180_000 }, async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-models-js-"));
  const key = Keypair.generate();
  const other = Keypair.generate();
  const file = (name, k) => {
    fs.writeFileSync(path.join(work, name), JSON.stringify([...k.secretKey]));
    return path.join(work, name);
  };
  const node = await startLocalNode({ work, programSo: PROGRAM, blockTimeMs: 50, models: [{ path: BLOB }], lane: { authority: key.publicKey.toBase58(), maxPositions: 2048 } });
  const { server, seen, url } = await serve(() => node);
  try {
    const keyFile = file("key.json", key);
    const otherFile = file("other.json", other);
    const rules = await readRules(node.connection);
    assert.strictEqual(rules.maxPositions, 2048);
    assert.ok(rules.authority.equals(key.publicKey));

    // The key has nothing to pay with until the story's payer gives it some, once.
    const llm = new Llm(node.connection, node.payer, node.program, loadInfo(256), { pollMs: 25 });
    assert.strictEqual(await fundAuthority(llm, key.publicKey), LAMPORTS_PER_SOL);
    assert.strictEqual(await fundAuthority(llm, key.publicKey), 0);
    assert.strictEqual(await node.connection.getBalance(key.publicKey, "processed"), LAMPORTS_PER_SOL);
    assert.strictEqual(await fundAuthority(llm, node.payer.publicKey), 0);
    assert.strictEqual(await fundAuthority(llm, null), 0);

    // Nothing but a notice goes through, not even from the key itself.
    const { blockhash } = await node.connection.getLatestBlockhash();
    const pay = signed([SystemProgram.transfer({ fromPubkey: key.publicKey, toPubkey: other.publicKey, lamports: 1_000_000 })], [key], blockhash);
    const options = { encoding: "base64" };
    for (const params of [[pay.toString("base64"), options], [], null, ["", options], [7, options], [pay.toString("base64")]]) assert.match((await sendNotice(node.connection, params)).error.message, /read-only/);

    // What the chain turns down is told as the chain tells it.
    const wrong = await sendNotice(node.connection, [signed([notice(key.publicKey)], [key], blockhash).toString("base64"), options]);
    assert.ok(wrong.error && !/read-only/.test(wrong.error.message), JSON.stringify(wrong));

    const second = path.join(work, "second.nllm");
    const blob = fs.readFileSync(BLOB);
    for (let i = blob.length >> 2; i < (blob.length * 3) / 4; i += 97) blob[i] ^= 4;
    fs.writeFileSync(second, blob);
    const cli = async (...args) => (await promisify(execFile)(NODE_BIN, ["model", ...args], { env: { ...process.env, RUST_LOG: "warn" } })).stdout;
    const address = /^address\s+(\S+)$/m.exec(await cli("show", second))[1];

    // Sent before it is announced: there is nothing to send it for.
    await assert.rejects(cli("upload", second, "--authority", keyFile, "--to", url), /announce/i);
    const from = (await node.connection.getSlot()) + 10;
    await assert.rejects(cli("announce", second, "--from-slot", String(from), "--authority", otherFile, "--rpc", url), new RegExp(key.publicKey.toBase58()));
    assert.strictEqual(seen.sent, 0);
    assert.match(await cli("announce", second, "--from-slot", String(from), "--authority", keyFile, "--rpc", url), new RegExp(`announced\\s+from slot ${from}`));
    assert.strictEqual(seen.sent, 1);

    // Its file, from somebody else and then from the key.
    await assert.rejects(cli("upload", second, "--authority", otherFile, "--to", url), /sign|key/i);
    const before = seen.pieces;
    await cli("upload", second, "--authority", keyFile, "--to", url);
    assert.ok(seen.pieces > before);

    for (const t0 = Date.now(); ; await new Promise((r) => setTimeout(r, 100))) {
      const r = await fetch(node.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLaneModels", params: [] }) });
      const { value } = (await r.json()).result;
      if (value.live.some((m) => m.model === address)) break;
      assert.ok(Date.now() - t0 < 60_000, JSON.stringify(value));
    }

    // Another one announced and taken back, from outside too.
    const third = path.join(work, "third.nllm");
    blob[blob.length >> 1] ^= 4;
    fs.writeFileSync(third, blob);
    const later = /^address\s+(\S+)$/m.exec(await cli("announce", third, "--from-slot", String((await node.connection.getSlot()) + 5_000), "--authority", keyFile, "--rpc", url))[1];
    const record = () => node.connection.getAccountInfo(new PublicKey(later), "processed");
    assert.ok(await record());
    await cli("retract", later, "--authority", keyFile, "--rpc", url);
    assert.strictEqual(await record(), null);
    assert.strictEqual(seen.sent, 3);

    // A piece that doesn't say where it goes, or is too big, stops here.
    const at = (q, body) => fetch(`${url}/sync/upload/${address}${q}`, { method: "POST", body });
    assert.strictEqual((await at("", "x")).status, 400);
    assert.strictEqual((await at("?at=0", Buffer.alloc(8 * 1024 * 1024 + 1))).status, 413);
  } finally {
    server.close();
    server.closeAllConnections();
    node.stop();
    await node.done;
    fs.rmSync(work, { recursive: true, force: true });
  }
});
