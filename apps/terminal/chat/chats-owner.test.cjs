"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Keypair } = require("@solana/web3.js");
const { chainBackend } = require("./chats.cjs");

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neuron-chats-owner-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const key = () => Keypair.generate().publicKey;
  const story = { payer: Keypair.generate() };
  const readers = { payer: Keypair.generate() };
  const chain = { node: { genesis: { genesis_blockhash: "g" } }, llm: story, model: { program: key(), address: key() } };
  const info = { name: "smollm2-360m-instruct", vocab: [], max_seq: 1024, bos: 1, parts: [1], kv_parts: [] };
  const made = [];
  const attached = [];
  const Session = {
    create: async (llm) => {
      made.push(llm);
      return { session: key(), lastTx: "tx" };
    },
    attach: async (llm, model, address) => {
      attached.push([llm, address.toBase58()]);
      return { session: address, read: async () => {} };
    },
  };
  const start = async () => {
    const backend = chainBackend({ chain: () => chain, llm: () => readers, info, enc: { encode: async () => [7] }, file: path.join(dir, "readers.json"), Session, modelAt: async () => ({}) });
    await backend.init();
    return backend;
  };
  return { readers, made, attached, start };
}

test("a session made for a reader is made under the readers' key and taken back after a restart", async (t) => {
  const { readers, made, attached, start } = setup(t);
  const { session } = await (await start()).start({ i: 0 }, [1, 7], 8);

  const restarted = await start();

  assert.deepEqual(made, [readers]);
  assert.deepEqual(attached, [[readers, session]]);
  assert.equal(restarted.holds({ i: 0 }), true);
});
