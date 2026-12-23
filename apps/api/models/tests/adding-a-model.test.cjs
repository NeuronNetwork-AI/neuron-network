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
const { loadInfo, startLocalNode, Llm, CHAIN, REPO } = require("../../../../packages/model-client/index.cjs");
const { PROGRAM_ID } = require("../../../../packages/lane-client/lane.cjs");
const { createApi } = require("../../contract/index.ts");
const { explorerRoutes, openExplorer } = require("../../explorer/index.ts");
const { UploadProgress } = require("../schemas.ts");
const { fundAuthority, laneModelsAt, modelsRoutes, NOTICE_METHODS, readRules, sendNotice } = require("../index.ts");

const RULES = PublicKey.findProgramAddressSync([Buffer.from("rules")], PROGRAM_ID)[0];
const NODE_BIN = process.env.NEURON_NODE_BIN || path.join(CHAIN, "target/release/neuron-node");
const PROGRAM = path.join(CHAIN, "target/deploy/neuron_llm_rollup.so");
const BLOB = path.join(REPO, "packages/model/weights/stories260K.nllm");
const missing = [NODE_BIN, PROGRAM, BLOB, path.join(REPO, "packages/model/target/release/neuron-llm")].filter((f) => !fs.existsSync(f));

const meta = (pubkey, isSigner, isWritable) => ({ pubkey, isSigner, isWritable });
function announcement(authority) {
  const keys = [meta(Keypair.generate().publicKey, false, true), meta(authority, true, true), meta(RULES, false, false), meta(SystemProgram.programId, false, false)];
  return new TransactionInstruction({ programId: PROGRAM_ID, keys, data: Buffer.concat([Buffer.from([7]), Buffer.alloc(64, 1)]) });
}
function signed(ixs, signers, blockhash) {
  const tx = new Transaction({ feePayer: signers[0].publicKey, recentBlockhash: blockhash }).add(...ixs);
  tx.sign(...signers);
  return tx.serialize();
}

async function serve(node) {
  const seen = { sent: 0, pieces: 0 };
  const allowed = () => true;
  const send = (params) => {
    seen.sent += 1;
    return sendNotice(node().connection, params);
  };
  const info = () => ({ model: null, parts: [] });
  const explorer = openExplorer({ url: () => node().url, node, info });
  const features = [explorerRoutes({ allowed, explorer, info, notices: { methods: NOTICE_METHODS, send }, log: () => {} }), modelsRoutes({ allowed, nodeUrl: () => node().url, lane: true, list: null })];
  const api = createApi({ features, log: () => {} });
  await api.ready();
  const server = http.createServer((req, res) => {
    const at = req.url.split("?")[0];
    if (at === "/") req.url = "/rpc";
    if (req.method === "POST" && at.startsWith("/sync/")) seen.pieces += 1;
    return api.answer(req, res);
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

    const llm = new Llm(node.connection, node.payer, node.program, loadInfo(256), { pollMs: 25 });
    assert.strictEqual(await fundAuthority(llm, key.publicKey), LAMPORTS_PER_SOL);
    assert.strictEqual(await fundAuthority(llm, key.publicKey), 0);
    assert.strictEqual(await node.connection.getBalance(key.publicKey, "processed"), LAMPORTS_PER_SOL);
    assert.strictEqual(await fundAuthority(llm, node.payer.publicKey), 0);
    assert.strictEqual(await fundAuthority(llm, null), 0);

    const { blockhash } = await node.connection.getLatestBlockhash();
    const pay = signed([SystemProgram.transfer({ fromPubkey: key.publicKey, toPubkey: other.publicKey, lamports: 1_000_000 })], [key], blockhash);
    const options = { encoding: "base64" };
    for (const params of [[pay.toString("base64"), options], [], null, ["", options], [7, options], [pay.toString("base64")]]) assert.strictEqual(await sendNotice(node.connection, params), null);

    const wrong = await sendNotice(node.connection, [signed([announcement(key.publicKey)], [key], blockhash).toString("base64"), options]);
    assert.ok(wrong?.error?.message, JSON.stringify(wrong));

    const second = path.join(work, "second.nllm");
    const blob = fs.readFileSync(BLOB);
    for (let i = blob.length >> 2; i < (blob.length * 3) / 4; i += 97) blob[i] ^= 4;
    fs.writeFileSync(second, blob);
    const cli = async (...args) => (await promisify(execFile)(NODE_BIN, ["model", ...args], { env: { ...process.env, RUST_LOG: "warn" } })).stdout;
    const address = /^address\s+(\S+)$/m.exec(await cli("show", second))[1];

    await assert.rejects(cli("upload", second, "--authority", keyFile, "--to", url), /announce/i);
    const from = (await node.connection.getSlot()) + 10;
    await assert.rejects(cli("announce", second, "--from-slot", String(from), "--authority", otherFile, "--rpc", url), new RegExp(key.publicKey.toBase58()));
    assert.strictEqual(seen.sent, 0);
    assert.match(await cli("announce", second, "--from-slot", String(from), "--authority", keyFile, "--rpc", url), new RegExp(`announced\\s+from slot ${from}`));
    assert.strictEqual(seen.sent, 1);

    await assert.rejects(cli("upload", second, "--authority", otherFile, "--to", url), /sign|key/i);
    const before = seen.pieces;
    await cli("upload", second, "--authority", keyFile, "--to", url);
    assert.ok(seen.pieces > before);
    assert.strictEqual(UploadProgress.parse(await (await fetch(`${url}/sync/upload/${address}`)).json()).model, address);

    for (const t0 = Date.now(); ; await new Promise((r) => setTimeout(r, 100))) {
      const live = await laneModelsAt(node.url);
      if (live.some((m) => m.model === address)) break;
      assert.ok(Date.now() - t0 < 60_000, JSON.stringify(live));
    }

    const third = path.join(work, "third.nllm");
    blob[blob.length >> 1] ^= 4;
    fs.writeFileSync(third, blob);
    const later = /^address\s+(\S+)$/m.exec(await cli("announce", third, "--from-slot", String((await node.connection.getSlot()) + 5_000), "--authority", keyFile, "--rpc", url))[1];
    const record = () => node.connection.getAccountInfo(new PublicKey(later), "processed");
    assert.ok(await record());
    await cli("retract", later, "--authority", keyFile, "--rpc", url);
    assert.strictEqual(await record(), null);
    assert.strictEqual(seen.sent, 3);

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
