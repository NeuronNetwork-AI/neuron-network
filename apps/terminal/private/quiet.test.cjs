"use strict";

// A private question from end to end, the way the terminal serves it: the page posts it, two
// machines take it over their link (the operators' /sync/work routes, in front of a node), write
// the same answer and send it back, and the page gets the answer with its receipt. What anything
// wrote to the log on the way is kept, and none of it may hold the question or the answer.

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { Keypair } = require("@solana/web3.js");
const { ed25519 } = require("@noble/curves/ed25519");
const { operatorsRoutes } = require("../operators/index.cjs");
const { approvedMachines, WorkLink, Receipts, PrivateDesk, privateRoutes } = require("./index.cjs");
const { HEADINGS } = require("./link.cjs");

const GENESIS = "GenesisHash1111111111111111111111111111111";
const MODEL = Keypair.generate().publicKey.toBase58();
const QUESTION = "what is the secret plan for the surprise party";
const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${server.address().port}`)));

// A model whose tokens are letters: 0 is a space, 1 "a", 2 "b" and so on.
const letters = {
  id: "small",
  name: "Small",
  address: MODEL,
  vocab: 27,
  bos: 0,
  maxSeq: 1024,
  prompt: async (text) => [0, ...[...text].map((c) => (c === " " ? 0 : c.charCodeAt(0) - 96))],
  words: (tokens) => tokens.map((t) => (t === 0 ? " " : String.fromCharCode(96 + t))).join(""),
};
// What both machines write: the question's words, backwards, which no log may hold either.
const write = (prompt) => prompt.slice(1).reverse();

/** A machine that writes answers, calling the terminal as `neuron-node write` does, until `stop.done`. */
async function machine(base, stop) {
  const pair = Keypair.generate();
  const key = pair.publicKey.toBase58();
  const post = async (route, call) => {
    const body = `${HEADINGS[route]}\n${JSON.stringify({ v: 1, genesis: GENESIS, at: Math.floor(Date.now() / 1000), call })}`;
    const signature = Buffer.from(ed25519.sign(Buffer.from(body), pair.secretKey.subarray(0, 32))).toString("base64");
    const r = await fetch(`${base}/sync/work/${route}`, { method: "POST", body, headers: { "x-neuron-key": key, "x-neuron-signature": signature } });
    return r.status === 200 ? r.json() : null;
  };
  const run = async () => {
    while (!stop.done) {
      const given = await post("take", { models: [MODEL], room: 1, holding: [], waitMs: 50 });
      for (const job of given ? given.jobs : []) {
        const account = Buffer.from(job.account, "base64");
        const prompt = Array.from({ length: account.readUInt32LE(84) }, (_, i) => account.readUInt32LE(192 + 4 * i));
        const tokens = write(prompt);
        await post("words", { words: [{ conversation: job.conversation, requestSlot: job.requestSlot, from: 0, tokens }] });
        const fingerprint = crypto.createHash("sha256").update(Buffer.from(tokens)).digest("hex");
        await post("answers", { answers: [{ conversation: job.conversation, request_slot: job.requestSlot, tokens, ended: 1, rng: 5, fingerprint, positions_read: prompt.length, positions_written: tokens.length }] });
      }
    }
  };
  return { key, running: run() };
}

/** Everything console.* is asked to print while `fn` runs, and its result. */
async function heard(fn) {
  const said = [];
  const kept = {};
  for (const name of ["log", "info", "warn", "error", "debug"]) {
    kept[name] = console[name];
    console[name] = (...parts) => said.push(parts.map(String).join(" "));
  }
  try {
    return { said, result: await fn() };
  } finally {
    Object.assign(console, kept);
  }
}

test("a private question reaches two machines and its answer only the asker, and nothing it passes logs a word of either", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "private-quiet-"));
  const reached = [];
  const node = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    reached.push({ url: req.url, body: Buffer.concat(chunks).toString() });
    setTimeout(() => res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ jobs: [], standing: { written: 0, late: 0, wrong: 0, behind: 0 }, chances: 3, sharePct: 100 })), 20);
  });
  const nodeUrl = await listen(node);
  const logged = [];
  const log = (m) => logged.push(m);
  const link = new WorkLink({ genesis: () => GENESIS, standing: () => null, chances: 3 });
  const approvedFile = path.join(dir, "approved.json");
  const operators = operatorsRoutes({ allowed: () => true, nodeUrl: () => nodeUrl, lane: true, lists: { dataDir: dir, first: [], chances: 3 }, startedAt: 0, lastAsked: null, reports: null, lending: null, privately: (call) => link.call(call), log });
  let desk = null;
  const routes = () => privateRoutes({ allowed: () => true, desk, log });
  const server = http.createServer((req, res) => {
    const url = req.url.split("?")[0];
    const asked = routes();
    if (asked.takes(req.method, url)) return asked.answer(req, res, url);
    if (operators.takes(req.method, url)) return operators.answer(req, res, url);
    return res.writeHead(404).end();
  });
  const base = await listen(server);
  const stop = { done: false };
  const machines = [await machine(base, stop), await machine(base, stop)];
  t.after(async () => {
    stop.done = true;
    await Promise.all(machines.map((m) => m.running));
    for (const s of [node, server]) {
      s.close();
      s.closeAllConnections();
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  fs.writeFileSync(approvedFile, JSON.stringify({ machines: machines.map((m) => m.key) }));
  const receiptsFile = path.join(dir, "private-receipts.jsonl");
  desk = new PrivateDesk({ models: { wording: (id) => (id === "small" ? letters : null), wordingAt: (a) => (a === MODEL ? letters : null) }, approved: approvedMachines(approvedFile), link, receipts: new Receipts(receiptsFile), log });
  for (let i = 0; i < 200 && link.working(new Set(machines.map((m) => m.key)), MODEL).length < 2; i++) await new Promise((r) => setTimeout(r, 10));

  const { said, result } = await heard(async () => {
    const r = await fetch(`${base}/feed/private`, { method: "POST", body: JSON.stringify({ text: QUESTION, model: "small" }) });
    return { status: r.status, body: await r.json() };
  });

  const reply = letters.words(write(await letters.prompt(QUESTION)));
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.reply, reply);
  assert.deepEqual([...result.body.receipt.machines].sort(), machines.map((m) => m.key).sort());
  const everything = [...said, ...logged, fs.readFileSync(receiptsFile, "utf8")].join("\n");
  for (const words of [QUESTION, reply, "secret", "trap esirprus"]) assert.ok(!everything.includes(words), `the log holds "${words}"`);
  const named = result.body.receipt.id;
  assert.ok(reached.every((call) => call.url === "/sync/work/take"), "only takes reached the node");
  assert.ok(reached.every((call) => !call.body.includes(named)));

  const check = await fetch(`${base}/feed/private/check`, { method: "POST", body: JSON.stringify({ receipt: named, salt: result.body.salt, prompt: QUESTION, answer: reply, tokens: result.body.tokens }) });
  const kept = await (await fetch(`${base}/feed/private/receipt?id=${named}`)).json();
  assert.deepEqual(kept, { id: named, model: MODEL, machines: result.body.receipt.machines, at: kept.at });
  assert.deepEqual(await check.json(), { match: true, receipt: kept });
});
