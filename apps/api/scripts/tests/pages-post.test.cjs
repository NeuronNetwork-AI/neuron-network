"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { Keypair, Transaction } = require("@solana/web3.js");
const { pages } = require("../../story/index.ts");

const LIMIT = { timeout: 60_000 };
const SCRIPT = path.join(__dirname, "../pages-post.ts");
const FIXTURES = path.join(__dirname, "../../story/tests/fixtures/written-by-the-first-version");
const IDL = JSON.parse(fs.readFileSync(path.join(__dirname, "../../../../packages/sdk/idl/neuron_record.json"), "utf8"));
const RECORDER = Keypair.fromSeed(new Uint8Array(32).fill(5));
const ADMIN = Keypair.fromSeed(new Uint8Array(32).fill(6));
const BLOCKHASH = Keypair.fromSeed(new Uint8Array(32).fill(7)).publicKey.toBase58();
const RECORD = pages.recordPda(1).toBase58();
const POST_USAGE = "usage: node apps/api/scripts/pages-post.ts --record story.jsonl --rpc <Solana RPC URL> --key <recorder keypair> [--id 1] [--program <address>] [--log pages.jsonl] [--max-pages N]\n       node apps/api/scripts/pages-post.ts init --rpc <URL> --admin <keypair> --recorder <address>\n";
const INIT_USAGE = "usage: node apps/api/scripts/pages-post.ts init --rpc <Solana RPC URL> --admin <the program's upgrade authority, a keypair> --recorder <address> [--id 1] [--program <address>]\n";

async function solanaHolding(t, account) {
  const sent = [];
  const slot = { context: { slot: 1 } };
  const answers = {
    getAccountInfo: () => ({ ...slot, value: account && { data: [account.toString("base64"), "base64"], executable: false, lamports: 1, owner: pages.PROGRAM_ID.toBase58(), rentEpoch: 0 } }),
    getLatestBlockhash: () => ({ ...slot, value: { blockhash: BLOCKHASH, lastValidBlockHeight: 100 } }),
    sendTransaction: ([raw]) => {
      sent.push(Transaction.from(Buffer.from(raw, "base64")));
      return "signature";
    },
    getSignatureStatuses: () => ({ ...slot, value: [{ slot: 1, confirmations: 1, err: null, confirmationStatus: "confirmed" }] }),
  };
  const server = http.createServer(async (req, res) => {
    let text = "";
    for await (const part of req) text += part;
    const { id, method, params } = JSON.parse(text);
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, result: answers[method](params) }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  return { rpc: `http://127.0.0.1:${server.address().port}/?key=secret`, host: `127.0.0.1:${server.address().port}`, sent };
}

function accountAt(pageCount, nextEntry) {
  const data = Buffer.alloc(550);
  Buffer.from(IDL.accounts.find((a) => a.name === "StoryRecord").discriminator).copy(data);
  ADMIN.publicKey.toBuffer().copy(data, 8);
  RECORDER.publicKey.toBuffer().copy(data, 40);
  data.writeBigUInt64LE(1n, 72);
  data.writeBigUInt64LE(BigInt(pageCount), 80);
  data.writeBigUInt64LE(BigInt(nextEntry), 88);
  data.writeBigUInt64LE(1322n, 160);
  return data;
}

function run(...args) {
  const child = spawn(process.execPath, [SCRIPT, ...args]);
  const said = { out: "", err: "" };
  child.stdout.on("data", (d) => { said.out += d; });
  child.stderr.on("data", (d) => { said.err += d; });
  return new Promise((resolve) => child.on("close", (code) => resolve({ code, ...said })));
}

const keyOf = (kp) => JSON.stringify([...kp.secretKey]);

test("without what it needs, each command says how to run it and fails", LIMIT, async () => {
  assert.deepEqual(await run(), { code: 1, out: "", err: POST_USAGE });
  assert.deepEqual(await run("init", "--rpc", "http://127.0.0.1:9"), { code: 1, out: "", err: INIT_USAGE });
});

test("init starts a record with one transaction, paid by the program's upgrade authority, that names the recorder", LIMIT, async (t) => {
  const { rpc, host, sent } = await solanaHolding(t, null);

  const said = await run("init", "--rpc", rpc, "--admin", keyOf(ADMIN), "--recorder", RECORDER.publicKey.toBase58());

  assert.deepEqual(said, { code: 0, out: `record ${RECORD} started on ${host} (story 1, recorder ${RECORDER.publicKey.toBase58()}): signature\n`, err: "" });
  assert.equal(sent.length, 1);
  const [{ keys, data, programId }] = sent[0].instructions;
  assert.equal(programId.toBase58(), IDL.address);
  assert.equal(data.toString("hex"), Buffer.from([...IDL.instructions.find((i) => i.name === "initialize").discriminator, 1, 0, 0, 0, 0, 0, 0, 0, ...RECORDER.publicKey.toBytes()]).toString("hex"));
  assert.deepEqual(keys.map((k) => [k.pubkey.toBase58(), k.isSigner, k.isWritable]).slice(0, 3), [[ADMIN.publicKey.toBase58(), true, true], [RECORD, false, true], [IDL.address, false, false]]);
  assert.equal(keys[4].pubkey.toBase58(), "11111111111111111111111111111111");
});

test("init sends nothing when the record is there already", LIMIT, async (t) => {
  const { rpc, sent } = await solanaHolding(t, accountAt(1, 2));

  const said = await run("init", "--rpc", rpc, "--admin", keyOf(ADMIN), "--recorder", RECORDER.publicKey.toBase58());

  assert.deepEqual(said, { code: 0, out: `record ${RECORD} is already started: 1 page, recorder ${RECORDER.publicKey.toBase58()}\n`, err: "" });
  assert.deepEqual(sent, []);
});

test("posting with nothing due sends nothing, says what the record holds, and never prints the address's key", LIMIT, async (t) => {
  const { rpc, host, sent } = await solanaHolding(t, accountAt(5, 31));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-pages-post-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const key = path.join(dir, "recorder.json");
  fs.writeFileSync(key, keyOf(RECORDER));

  const said = await run("--record", path.join(FIXTURES, "story.jsonl"), "--rpc", rpc, "--key", key);

  assert.deepEqual(said, { code: 0, out: "0 pages posted; the record holds 5 pages, 31 entries, 1322 bytes of text\n", err: `pages: record ${RECORD} on ${host}, recorder ${RECORDER.publicKey.toBase58()}\n` });
  assert.deepEqual(sent, []);
});
