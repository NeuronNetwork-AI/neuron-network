import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519";
import { startDriver, skipWithout, CHAT_DRIVER_NEEDS } from "./driver-start.ts";
import type { RunningDriver } from "./driver-start.ts";

const skip = skipWithout(...CHAT_DRIVER_NEEDS);
let dir: string;
let accessFile: string;
let driver: RunningDriver;
let edits = 0;

function setAccess(models: Record<string, string>): void {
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
}, { timeout: 90_000 });
test.after(async () => {
  if (!driver) return;
  await driver.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

let viewers = 0;
async function post(route: string, body: object) {
  viewers += 1;
  const r = await fetch(driver.url + route, { method: "POST", headers: { "content-type": "application/json", "x-real-ip": `10.2.0.${viewers}` }, body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as { sign: string; chat: string; error: string } };
}
const offered = async () => ((await (await fetch(`${driver.url}/feed/chat`)).json()) as { models: { id: string; holders?: boolean }[] }).models;

test("a model the access file gates is marked and turns away a message with no pass, and freeing it takes the next message", { skip, timeout: 30_000 }, async () => {
  const id = (await offered())[0]?.id;
  assert.ok(id);
  setAccess({ [id]: "gated" });

  const marked = (await offered())[0]?.holders;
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
