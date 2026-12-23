"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Keypair } = require("@solana/web3.js");
const { ed25519 } = require("@noble/curves/ed25519");
const { startDriver, skipWithout, CHAT_DRIVER_NEEDS } = require("./driver-start.cjs");

const skip = skipWithout(...CHAT_DRIVER_NEEDS);
let dir;
let accessFile;
let driver;
let edits = 0;

function setAccess(models) {
  fs.writeFileSync(accessFile, JSON.stringify({ models }));
  edits += 1;
  fs.utimesSync(accessFile, edits, edits);
}

test.before(async () => {
  if (skip) return;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-driver-gate-"));
  accessFile = path.join(dir, "access.json");
  setAccess({});
  driver = await startDriver({ args: ["--reader-terminal"], settings: { GATE_ACCESS_FILE: accessFile } });
}, { timeout: 60_000 });
test.after(async () => {
  if (!driver) return;
  await driver.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

let viewers = 0;
async function post(route, body) {
  viewers += 1;
  const r = await fetch(driver.url + route, { method: "POST", headers: { "content-type": "application/json", "x-real-ip": `10.2.0.${viewers}` }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
const offered = async () => (await (await fetch(`${driver.url}/feed/chat`)).json()).models;

test("a model the access file gates is marked and turns away a message with no pass, and freeing it takes the next message", { skip, timeout: 30_000 }, async () => {
  const [{ id }] = await offered();
  setAccess({ [id]: "gated" });

  const marked = (await offered())[0].holders;
  const shut = await post("/feed/chat", { text: "hello", model: id });
  setAccess({ [id]: "free" });
  const open = await post("/feed/chat", { text: "hello", model: id });

  assert.equal(marked, true);
  assert.deepEqual([shut.status, shut.body.error], [401, "pass"]);
  assert.equal(open.status, 200);
  assert.equal(typeof open.body.chat, "string");
});

test("with no providers set, a wallet's signed sign-in is answered that it can't be checked", { skip, timeout: 30_000 }, async () => {
  const wallet = Keypair.generate();
  const { body } = await post("/feed/holder", { wallet: wallet.publicKey.toBase58() });
  const signature = Buffer.from(ed25519.sign(Buffer.from(body.sign), wallet.secretKey.slice(0, 32))).toString("base64");

  const answer = await post("/feed/holder", { message: body.sign, signature });

  assert.deepEqual([answer.status, answer.body.error], [503, "lookup"]);
});
