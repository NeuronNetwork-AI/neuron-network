import test from "node:test";
import assert from "node:assert/strict";
import { Keypair, Transaction } from "@solana/web3.js";
import type { Connection, PublicKey } from "@solana/web3.js";
import { found } from "../../../tests/shared/found.ts";
import { Llm } from "../chain.ts";

type ModelAccount = { owner: PublicKey; lamports: number; data: Buffer };
type Made = { held?: Buffer; locked?: boolean; authority?: PublicKey; magic?: string; length?: number; owner?: PublicKey };
type Uploading = { isDropped?: (write: number) => boolean; sha256?: string };
type Options = { onProgress?: (done: number, total: number) => void };

const LIMIT = { timeout: 15_000 };
const HEADER = 96;
const CHUNK = 960;
const LOCKED = 1;
const WRITE = 1;
const FINALIZE = 2;
const FINGERPRINT = "ab".repeat(32);
const OTHER_FINGERPRINT = "cd".repeat(32);
const BLOB = Buffer.concat(["a", "b", "c"].map((letter) => Buffer.alloc(CHUNK, letter)));
const [payer, program] = [Keypair.generate(), Keypair.generate().publicKey];

function modelAccount({ held = Buffer.alloc(BLOB.length), locked = false, authority = payer.publicKey, magic = "NMDL", length = BLOB.length, owner = program }: Made = {}): ModelAccount {
  const header = Buffer.alloc(HEADER);
  header.write(magic, 0, "latin1");
  header.writeUInt32LE(locked ? LOCKED : 0, 4);
  header.writeUInt32LE(length, 8);
  authority.toBuffer().copy(header, 16);
  if (locked) header.write(FINGERPRINT, 48, "hex");
  return { owner, lamports: 7, data: Buffer.concat([header, held]) };
}

function upload(account: ModelAccount | null, { isDropped = () => false, sha256 = FINGERPRINT }: Uploading = {}) {
  const written: number[] = [];
  const run = (data: Buffer) => {
    const held = found(account).data;
    if (data[0] === FINALIZE) {
      held.writeUInt32LE(LOCKED, 4);
      held.write(FINGERPRINT, 48, "hex");
    }
    if (data[0] !== WRITE) return;
    const at = data.readUInt32LE(1);
    written.push(at);
    if (!isDropped(written.length)) data.copy(held, HEADER + at, 5);
  };
  const connection = {
    getAccountInfo: async () => account,
    getLatestBlockhash: async () => ({ blockhash: Keypair.generate().publicKey.toBase58() }),
    getSignatureStatuses: async (signatures: string[]) => ({ value: signatures.map(() => ({ confirmationStatus: "confirmed", err: null })) }),
    sendRawTransaction: async (wire: Buffer) => {
      run(found(Transaction.from(wire).instructions[0]).data);
      return "a signature";
    },
  };
  const llm = new Llm(connection as unknown as Connection, payer, program, { sha256 }, { pollMs: 5 });
  const model = Keypair.generate().publicKey;
  return { written, name: model.toBase58(), resume: (options: Options = {}) => llm.uploadModel(BLOB, { resume: model.toBase58(), ...options }) };
}

test("an upload that was cut off writes only what the chain doesn't hold, then locks the model", LIMIT, async () => {
  const account = modelAccount({ held: Buffer.concat([BLOB.subarray(0, CHUNK), Buffer.alloc(CHUNK), BLOB.subarray(2 * CHUNK)]) });
  const { written, resume } = upload(account);
  const progress: [done: number, total: number][] = [];

  const { hash, writes } = await resume({ onProgress: (done, total) => progress.push([done, total]) });

  assert.deepEqual(written, [960]);
  assert.ok(account.data.subarray(HEADER).equals(BLOB));
  assert.deepEqual({ hash, writes, locked: account.data.readUInt32LE(4) }, { hash: FINGERPRINT, writes: 2, locked: LOCKED });
  assert.deepEqual(progress, [[2, 3], [3, 3]]);
});

test("a piece of the model that is lost on its way is written again, and only that piece", LIMIT, async () => {
  const account = modelAccount();
  const { written, resume } = upload(account, { isDropped: (n) => n === 2 });

  await resume();

  assert.deepEqual(written, [0, 960, 1920, 960]);
  assert.ok(account.data.subarray(HEADER).equals(BLOB));
});

test("a model that is already locked isn't written to", LIMIT, async () => {
  const { written, resume } = upload(modelAccount({ held: BLOB, locked: true }));

  const { hash, writes, lamports } = await resume();

  assert.deepEqual({ hash, writes, lamports, written }, { hash: FINGERPRINT, writes: 0, lamports: 7, written: [] });
});

test("a locked model that isn't the one being uploaded is refused", LIMIT, async () => {
  const { resume } = upload(modelAccount({ held: BLOB, locked: true }), { sha256: OTHER_FINGERPRINT });

  await assert.rejects(resume(), { message: `model hash ${FINGERPRINT} != ${OTHER_FINGERPRINT}` });
});

test("a model whose bytes on the chain have another fingerprint once locked is refused", LIMIT, async () => {
  const { resume } = upload(modelAccount({ held: BLOB }), { sha256: OTHER_FINGERPRINT });

  await assert.rejects(resume(), { message: `model hash ${FINGERPRINT} != ${OTHER_FINGERPRINT}` });
});

const NOT_OURS: [what: string, account: () => ModelAccount | null, says: string][] = [
  ["is gone", () => null, "is not a model account of this program"],
  ["belongs to another program", () => modelAccount({ owner: Keypair.generate().publicKey }), "is not a model account of this program"],
  ["was never started", () => modelAccount({ magic: "\0\0\0\0" }), "is not initialized"],
  ["was made for another size", () => modelAccount({ length: 5 }), "holds a 5-byte blob, not 2880"],
  ["is someone else's", () => modelAccount({ authority: Keypair.generate().publicKey }), "belongs to another authority"],
];

for (const [what, account, says] of NOT_OURS) {
  test(`an account that ${what} isn't written to`, LIMIT, async () => {
    const { written, name, resume } = upload(account());

    await assert.rejects(resume(), { message: `${name} ${says}` });
    assert.deepEqual(written, []);
  });
}
