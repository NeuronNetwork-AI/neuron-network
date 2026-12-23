import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Keypair, SystemProgram, Transaction } from "@solana/web3.js";
import { check as checkAsks } from "../asks-backup.ts";
import { instructionsOf } from "../pages-history.ts";
import { check as checkProfiles } from "../profiles-backup.ts";

const WRONG_MESSAGE = /the message doesn't say what the entry says/;

test("a question with no wallet and a message nobody can read is a problem, and the rest is still checked", () => {
  const log = `${JSON.stringify({ type: "asked", id: "a", message: "?" })}\n${JSON.stringify({ type: "answered", id: "b" })}\n`;

  const { problems, lines } = checkAsks(log);

  assert.equal(lines, 2);
  assert.match(problems[0] ?? "", WRONG_MESSAGE);
  assert.match(problems[1] ?? "", /isn't in the log/);
});

test("a profile with no wallet and a message nobody can read is a problem", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-odd-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "profiles.jsonl");
  fs.writeFileSync(file, `${JSON.stringify({ type: "profile", id: "a", message: "?" })}\n`);

  assert.ok(checkProfiles(file).problems.some((problem) => WRONG_MESSAGE.test(problem)));
});

test("a node that answers with an error of null has answered", async (t) => {
  const payer = Keypair.fromSeed(new Uint8Array(32).fill(3));
  const transaction = new Transaction({ feePayer: payer.publicKey, recentBlockhash: payer.publicKey.toBase58() }).add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: payer.publicKey, lamports: 1 }));
  transaction.sign(payer);
  const result = { transaction: [transaction.serialize().toString("base64"), "base64"], blockTime: 7 };
  const node = http.createServer((_req, res) => res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result, error: null })));
  await new Promise<void>((resolve) => node.listen(0, "127.0.0.1", resolve));
  t.after(() => node.close());

  const read = await instructionsOf(`http://127.0.0.1:${(node.address() as AddressInfo).port}`, "signature", payer.publicKey);

  assert.deepEqual(read, { blockTime: 7, instructions: [] });
});
