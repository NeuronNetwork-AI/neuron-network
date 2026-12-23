import test from "node:test";
import assert from "node:assert/strict";
import { Keypair, PublicKey } from "@solana/web3.js";
import { openPages } from "../opening.ts";
import { recordPda, PROGRAM_ID } from "../program.ts";

const NOWHERE = "http://127.0.0.1:9/?key=secret";
const kp = Keypair.generate();
const settings = (more: Partial<Parameters<typeof openPages>[0]>) => ({ file: "/nonexistent", url: NOWHERE, key: JSON.stringify([...kp.secretKey]), id: 7, program: undefined, log: null, priority: 5, ...more });

test("posting needs a Solana address and the recorder's key", () => {
  for (const missing of [{ url: undefined }, { key: undefined }]) {
    assert.throws(() => openPages(settings(missing)), { message: "PAGES_RPC_URL and the recorder's key (PAGES_KEY or PAGES_KEYPAIR) have to be set" });
  }
});

test("posting says where the pages go, without the key in the address", (t) => {
  const said: string[] = [];
  const pages = openPages(settings({ say: (m) => said.push(m) }));
  t.after(() => pages.stop());
  const record = recordPda(7).toBase58();
  assert.equal(said[0], `the story's pages go to record ${record} on 127.0.0.1:9, signed by ${kp.publicKey.toBase58()}`);
  assert.deepEqual(pages.info(), { program: PROGRAM_ID.toBase58(), record, id: 7, posted: 0, last: null, problem: null });
  assert.equal(pages.priority, 5);
});

test("another copy of the program can be named", (t) => {
  const program = Keypair.generate().publicKey.toBase58();
  const pages = openPages(settings({ program, say: () => {} }));
  t.after(() => pages.stop());
  assert.equal(pages.info().record, recordPda(7, new PublicKey(program)).toBase58());
});
