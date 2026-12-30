// Post-quantum keys for Neuron Network transactions: the client side of
// apps/chain/sequencer/src/pq.rs, which is the reference for every byte here.
//
// A transaction keeps its ordinary Ed25519 signatures. A signer that has registered a
// post-quantum key also adds an Attest instruction carrying a signature by that key over the
// whole message. Once the signer's record says "required", the chain admits nothing from that
// signer without one.
//
//   await load();                              // once: the signing library is an ES module
//   const key = PqKey.generate();              // or PqKey.readOrCreate(file)
//   const ixs = await registerIxs(conn, payer.publicKey, owner.publicKey, key);
//   ...build a legacy Transaction that ends with attestIx(signer, key) per attesting signer...
//   attest(tx, new Map([[signer.toBase58(), key]]));   // fills the signatures in
//   send(signedWire(tx, ed25519Signers));              // signs and encodes, no 1,232-byte limit
//
// web3.js can't write a message over Solana's 1,232 bytes (an attestation alone is 2,486),
// so the message is encoded and Ed25519-signed here: `messageBytes` and `signedWire`.
// web3.js still decides the order of the account keys (`layout`).

import { PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import type { AccountMeta, Commitment, Connection, Message, Signer } from "@solana/web3.js";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

type MlDsa = (typeof import("@noble/post-quantum/ml-dsa.js"))["ml_dsa44"];
export type Attester = Pick<PqKey, "keyHash" | "sign">;
export type PqRecord = { scheme: number; required: boolean; owner: PublicKey; keyHash: Buffer; publicKey: Buffer };
export type Attestation = { signer: PublicKey; scheme: number; keyHash: Buffer; signature: Buffer; signsTheTransaction: boolean; digest: Buffer };

export const PROGRAM_ID = new PublicKey("NeuronPostQuantumKeys1111111111111111111111");
const NATIVE_LOADER = new PublicKey("NativeLoader1111111111111111111111111111111");
const RECORD_SEED = "pq";
export const SCHEME_ML_DSA_44 = 1;
export const PUBLIC_KEY_LEN = 1312;
export const SIGNATURE_LEN = 2420;
const MESSAGE_DOMAIN = Buffer.from("neuron-pq-tx-v1");
const ATTEST_DOMAIN = Buffer.from("neuron-pq-attest-v1");
const SIGNING_CONTEXT = Buffer.from("neuron-network/tx/v1");
const KEY_DOMAIN = Buffer.from("neuron-pq-key-v1");
// A record: version, scheme, flags, 5 zero bytes, owner (32), key hash (32), key length (2), key.
const RECORD_HEADER_LEN = 74;
export const RECORD_SIZE = RECORD_HEADER_LEN + PUBLIC_KEY_LEN;
// Attest data: tag, scheme, signer (32), key hash (32), then the signature.
export const ATTEST_HEADER_LEN = 66;
const TAG = { register: 0, setRequired: 1, rotate: 2, attest: 3 };

const sha256 = (...parts: Uint8Array[]): Buffer => {
  const h = crypto.createHash("sha256");
  for (const p of parts) h.update(p);
  return h.digest();
};

let mlDsa: MlDsa | null = null;
/** Loads the signing library (an ES module). Call once before making or using keys. */
export async function load(): Promise<MlDsa> {
  if (!mlDsa) mlDsa = (await import("@noble/post-quantum/ml-dsa.js")).ml_dsa44;
  return mlDsa;
}
function lib(): MlDsa {
  if (!mlDsa) throw new Error("pq: call `await load()` first");
  return mlDsa;
}

/** An ML-DSA-44 key pair, kept as its 32-byte seed (FIPS 204 key generation is a function of it). */
export class PqKey {
  readonly seed: Buffer;
  readonly scheme: number;
  readonly publicKey: Buffer;
  readonly secretKey: Uint8Array;
  readonly keyHash: Buffer;

  constructor(seed: Uint8Array) {
    if (!(seed instanceof Uint8Array) || seed.length !== 32) throw new Error("pq: a key seed is 32 bytes");
    const { publicKey, secretKey } = lib().keygen(Uint8Array.from(seed));
    this.seed = Buffer.from(seed);
    this.scheme = SCHEME_ML_DSA_44;
    this.publicKey = Buffer.from(publicKey);
    this.secretKey = secretKey;
    this.keyHash = keyHash(this.scheme, this.publicKey);
  }
  static generate(): PqKey {
    return new PqKey(crypto.randomBytes(32));
  }
  /** Reads a key file written by `readOrCreate`. Errors name the file and never its content. */
  static read(file: string): PqKey {
    let j: { scheme?: unknown; seed?: unknown } | null;
    try {
      j = JSON.parse(readSecretFile(file));
    } catch (e) {
      // (A JSON error can quote what it read.)
      throw new Error(`${file} is not a readable post-quantum key file${(e as NodeJS.ErrnoException).code ? `: ${(e as NodeJS.ErrnoException).code}` : ""}`);
    }
    if (!j || j.scheme !== "ml-dsa-44") throw new Error(`${file}: not an ML-DSA-44 key file`);
    if (typeof j.seed !== "string" || !/^[0-9a-f]{64}$/.test(j.seed)) throw new Error(`${file}: the seed isn't 32 bytes of hex`);
    return new PqKey(Buffer.from(j.seed, "hex"));
  }
  /**
   * The key in `file`, made first if the file isn't there (owner-only, like a keypair file).
   * A new key is on disk for good before this returns, and is read back from there, so the
   * key that gets registered is the one a later start will find.
   */
  static readOrCreate(file: string): PqKey {
    if (!fs.existsSync(file)) createSecretFile(file, JSON.stringify({ scheme: "ml-dsa-44", seed: crypto.randomBytes(32).toString("hex") }));
    return PqKey.read(file);
  }
  /** Signs a 32-byte digest from `signingDigest`. */
  sign(digest: Uint8Array): Buffer {
    return Buffer.from(lib().sign(digest, this.secretKey, { context: SIGNING_CONTEXT }));
  }
}

/**
 * Writes a new secret file (a key) so that it is either there in full or not at all: written
 * beside its place, flushed to disk, then given its name, and the directory flushed too. It
 * never replaces a file: if `file` exists by then (another process made it), that one stays
 * and this text is dropped. Owner-only.
 */
export function createSecretFile(file: string, text: string): void {
  const dir = path.dirname(file);
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`);
  const fd = fs.openSync(tmp, "wx", 0o600);
  try {
    fs.writeSync(fd, text);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  try {
    fs.linkSync(tmp, file); // unlike a rename, fails if the name is taken
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  } finally {
    fs.unlinkSync(tmp);
  }
  const d = fs.openSync(dir, "r");
  try {
    fs.fsyncSync(d);
  } finally {
    fs.closeSync(d);
  }
}

/** A secret file's text. Takes away any access others had to it (a file copied in by hand). */
export function readSecretFile(file: string): string {
  if (process.platform !== "win32" && fs.statSync(file).mode & 0o077) fs.chmodSync(file, 0o600);
  return fs.readFileSync(file, "utf8");
}

/** What a record and an Attest name a key by. */
export function keyHash(scheme: number, publicKey: Uint8Array): Buffer {
  return sha256(KEY_DOMAIN, Buffer.from([scheme]), publicKey);
}

/** Where `owner`'s record lives. */
export function recordAddress(owner: PublicKey): Promise<PublicKey> {
  return PublicKey.createWithSeed(owner, RECORD_SEED, PROGRAM_ID);
}

/** `owner`'s record, or null if it has registered no key. */
export async function readRecord(connection: Pick<Connection, "getAccountInfo">, owner: PublicKey, commitment: Commitment = "processed"): Promise<PqRecord | null> {
  const a = await connection.getAccountInfo(await recordAddress(owner), commitment);
  if (!a || !a.owner.equals(PROGRAM_ID) || a.data.length < RECORD_HEADER_LEN || a.data[0] !== 1) return null;
  const n = a.data.readUInt16LE(72);
  return {
    scheme: a.data[1]!,
    required: (a.data[2]! & 1) === 1,
    owner: new PublicKey(a.data.subarray(8, 40)),
    keyHash: Buffer.from(a.data.subarray(40, 72)),
    publicKey: Buffer.from(a.data.subarray(RECORD_HEADER_LEN, RECORD_HEADER_LEN + n)),
  };
}

/**
 * Whether the chain at `connection` has post-quantum keys switched on: the program is there.
 * Lamports alone don't count. Before the switch the address is an ordinary one that anyone
 * can pay.
 */
export async function isActive(connection: Pick<Connection, "getAccountInfo">): Promise<boolean> {
  const a = await connection.getAccountInfo(PROGRAM_ID, "processed");
  return a !== null && a.executable && a.owner.equals(NATIVE_LOADER);
}

const ix = (keys: AccountMeta[], data: Buffer): TransactionInstruction => new TransactionInstruction({ programId: PROGRAM_ID, keys, data });
const recordAndOwner = (record: PublicKey, owner: PublicKey): AccountMeta[] => [
  { pubkey: record, isSigner: false, isWritable: true },
  { pubkey: owner, isSigner: true, isWritable: false },
];

/**
 * One signer's attestation, its signature still zero: `attest` fills it in once the message
 * is complete. It lists the signer, so a key that signs the transaction but that no other
 * instruction mentions is still one of its signers.
 */
export function attestIx(signer: PublicKey, key: Pick<PqKey, "scheme" | "keyHash">): TransactionInstruction {
  const data = Buffer.concat([Buffer.from([TAG.attest, key.scheme]), signer.toBuffer(), key.keyHash, Buffer.alloc(SIGNATURE_LEN)]);
  return ix([{ pubkey: signer, isSigner: true, isWritable: false }], data);
}

/**
 * The instructions that register `key` for `owner`: its record account (paid for by `payer`),
 * and Register. The transaction also needs `attestIx(owner, key)`: proof that the key's
 * holder signed for this owner.
 *
 * The record is made in place: a transfer of the rent, then an allocation that only `owner`
 * can sign and that hands the account to the program. Creating the account in one step
 * (CreateAccountWithSeed) would fail if anyone had sent lamports to the address first, and
 * anyone can. Made in place it works either way.
 */
export async function registerIxs(connection: Connection, payer: PublicKey, owner: PublicKey, key: Pick<PqKey, "scheme" | "publicKey">): Promise<TransactionInstruction[]> {
  const record = await recordAddress(owner);
  const rent = await connection.getMinimumBalanceForRentExemption(RECORD_SIZE);
  const there = await connection.getAccountInfo(record, "processed");
  const register = ix(recordAndOwner(record, owner), Buffer.concat([Buffer.from([TAG.register, key.scheme]), key.publicKey]));
  if (there && there.owner.equals(PROGRAM_ID)) {
    // The record was made and never filled (an earlier run stopped in between).
    if (there.data.length !== RECORD_SIZE || there.data[0] !== 0) throw new Error(`pq: ${owner.toBase58()} already has a record`);
    return [register];
  }
  if (there && (!there.owner.equals(SystemProgram.programId) || there.data.length !== 0)) throw new Error(`pq: the record address of ${owner.toBase58()} is taken`);
  const held = there ? there.lamports : 0;
  return [
    ...(held < rent ? [SystemProgram.transfer({ fromPubkey: payer, toPubkey: record, lamports: rent - held })] : []),
    SystemProgram.allocate({ accountPubkey: record, basePubkey: owner, seed: RECORD_SEED, space: RECORD_SIZE, programId: PROGRAM_ID }),
    register,
  ];
}

/** Turns "required" on or off for `owner`. Needs an attestation by its registered key. */
export async function setRequiredIx(owner: PublicKey, required: boolean, key: Pick<PqKey, "keyHash">): Promise<TransactionInstruction> {
  return ix(recordAndOwner(await recordAddress(owner), owner), Buffer.concat([Buffer.from([TAG.setRequired, required ? 1 : 0]), key.keyHash]));
}

/**
 * Replaces `owner`'s key. Needs attestations by the current key and the new one: add
 * `attestIx(owner, current)` and `attestIx(owner, next)`, and give `attest` both keys for
 * that owner (`new Map([[owner.toBase58(), [current, next]]])`).
 */
export async function rotateIx(owner: PublicKey, current: Pick<PqKey, "keyHash">, next: Pick<PqKey, "scheme" | "publicKey">): Promise<TransactionInstruction> {
  return ix(recordAndOwner(await recordAddress(owner), owner), Buffer.concat([Buffer.from([TAG.rotate, next.scheme]), current.keyHash, next.publicKey]));
}

function shortvec(n: number): Buffer {
  const out: number[] = [];
  for (;;) {
    const b = n & 0x7f;
    n >>= 7;
    if (!n) return Buffer.from([...out, b]);
    out.push(b | 0x80);
  }
}

/**
 * How web3.js lays `tx` out as a message: the header, the account keys in order, and each
 * instruction's indexes into them. Compiled from a copy of `tx` whose instructions carry no
 * data: web3.js turns instruction data into base58 text while compiling, which takes seconds
 * for tens of kilobytes, and nothing in the layout depends on the data.
 */
export function layout(tx: Transaction): Message {
  if (tx.nonceInfo) throw new Error("pq: a durable-nonce transaction can't be attested");
  if (!tx.feePayer || !tx.recentBlockhash) throw new Error("pq: the transaction needs its fee payer and blockhash first");
  const bare = new Transaction({ feePayer: tx.feePayer, recentBlockhash: tx.recentBlockhash });
  for (const i of tx.instructions) bare.add(new TransactionInstruction({ programId: i.programId, keys: i.keys, data: Buffer.alloc(0) }));
  return bare.compileMessage();
}

/**
 * The message of `tx` (a legacy Transaction with its fee payer and blockhash set) as it is
 * signed: what `tx.serializeMessage()` returns, without its 1,232-byte limit. `m` is
 * `layout(tx)`, for a caller that already has it.
 */
export function messageBytes(tx: Transaction, m: Message = layout(tx)): Buffer {
  const h = m.header;
  const parts = [
    Buffer.from([h.numRequiredSignatures, h.numReadonlySignedAccounts, h.numReadonlyUnsignedAccounts]),
    shortvec(m.accountKeys.length),
    ...m.accountKeys.map((k) => k.toBuffer()),
    new PublicKey(m.recentBlockhash).toBuffer(), // a blockhash is 32 bytes in base58, like a key
    shortvec(m.instructions.length),
  ];
  // The compiled instructions are in the transaction's order; their data is the
  // transaction's own.
  m.instructions.forEach((c, i) => {
    const data = tx.instructions[i]!.data;
    parts.push(Buffer.from([c.programIdIndex]), shortvec(c.accounts.length), Buffer.from(c.accounts), shortvec(data.length), data);
  });
  return Buffer.concat(parts);
}

const isAttest = (i: TransactionInstruction): boolean => i.programId.equals(PROGRAM_ID) && i.data[0] === TAG.attest && i.data.length > ATTEST_HEADER_LEN;

/**
 * `tx` as its attestations see it, in 32 bytes: the message with every Attest signature
 * zero, under a domain tag. `tx` must not be attested yet. `m` is `layout(tx)`.
 */
export function messageDigest(tx: Transaction, m: Message = layout(tx)): Buffer {
  for (const i of tx.instructions) {
    if (isAttest(i) && i.data.subarray(ATTEST_HEADER_LEN).some((b) => b !== 0)) throw new Error("pq: the transaction is already attested");
  }
  return sha256(MESSAGE_DOMAIN, messageBytes(tx, m));
}

/**
 * The 32 bytes one attestation signs: the message's digest, tied to the signer the
 * attestation is for and to the key it names. A signature is good for that one signer.
 */
export function signingDigest(messageDigest: Uint8Array, signer: PublicKey, keyHash: Uint8Array): Buffer {
  if (messageDigest.length !== 32 || keyHash.length !== 32) throw new Error("pq: a digest and a key hash are 32 bytes each");
  return sha256(ATTEST_DOMAIN, signer.toBuffer(), keyHash, messageDigest);
}

/**
 * Fills in every Attest signature of `tx` (a legacy Transaction with its fee payer and
 * blockhash set). `keys` maps a signer (base58) to its PqKey, or to several (rotating a key
 * takes an attestation by the old one and by the new one); each attestation is signed by
 * the key it names. Nothing is written unless every one can be signed. Ed25519-sign
 * afterwards (`signedWire`): those signatures cover the attestations. `m` is `layout(tx)`.
 */
export function attest(tx: Transaction, keys: ReadonlyMap<string, Attester | Attester[]>, m: Message = layout(tx)): Transaction {
  const digest = messageDigest(tx, m);
  const filled: [TransactionInstruction, Buffer][] = [];
  for (const i of tx.instructions) {
    if (!isAttest(i)) continue;
    const signer = new PublicKey(i.data.subarray(2, 34));
    const named = i.data.subarray(34, ATTEST_HEADER_LEN);
    const key = [keys.get(signer.toBase58()) || []].flat().find((k) => k.keyHash.equals(named));
    if (!key) throw new Error(`pq: no key for the attestation by ${signer.toBase58()}`);
    // A fresh buffer: an instruction's data may be shared with whoever built it.
    filled.push([i, Buffer.concat([i.data.subarray(0, ATTEST_HEADER_LEN), key.sign(signingDigest(digest, signer, named))])]);
  }
  for (const [i, data] of filled) i.data = data;
  return tx;
}

const ED25519_PKCS8 = Buffer.from("302e020100300506032b657004220420", "hex");
const ed25519Sign = (keypair: Signer, message: Buffer): Buffer =>
  crypto.sign(null, message, crypto.createPrivateKey({ key: Buffer.concat([ED25519_PKCS8, Buffer.from(keypair.secretKey.subarray(0, 32))]), format: "der", type: "pkcs8" }));

/**
 * `tx` signed by `signers` (Keypairs, in any order; every signer the message needs must be
 * there) as it goes on the wire: the signatures, then the message. For a transaction web3.js
 * can serialize, the same bytes as `tx.sign(...signers); tx.serialize()`. `m` is `layout(tx)`.
 */
export function signedWire(tx: Transaction, signers: Signer[], m: Message = layout(tx)): Buffer {
  const message = messageBytes(tx, m);
  const sigs = m.accountKeys.slice(0, m.header.numRequiredSignatures).map((k) => {
    const kp = signers.find((s) => s.publicKey.equals(k));
    if (!kp) throw new Error(`pq: ${k.toBase58()} must sign and isn't among the signers`);
    return ed25519Sign(kp, message);
  });
  return Buffer.concat([shortvec(sigs.length), ...sigs, message]);
}

/**
 * Whether `signature` is `key`'s (its public key bytes) over an attestation's digest:
 * `signingDigest`, or the `digest` of an entry from `attestationsOf`.
 */
export function verify(publicKey: Uint8Array, digest: Uint8Array, signature: Uint8Array): boolean {
  try {
    return lib().verify(Uint8Array.from(signature), Uint8Array.from(digest), Uint8Array.from(publicKey), { context: SIGNING_CONTEXT });
  } catch (_) {
    return false; // a key or signature of the wrong length
  }
}

/**
 * The attestations in a transaction as it went on the wire (what getTransaction returns with
 * `encoding: "base64"`), read straight from its bytes: for each, the signer, the key's hash,
 * the signature and the `digest` that signature signs. Also the transaction's own `signers`,
 * the fee payer first. Nothing here trusts the node: check each attestation against the
 * signer's registered public key with `verify`.
 */
export function attestationsOf(wire: Uint8Array): { messageDigest: Buffer; signers: PublicKey[]; attestations: Attestation[] } {
  let at = 0;
  const byte = (): number => wire[at++]!;
  const vec = (): number => {
    let n = 0;
    for (let shift = 0; ; shift += 7) {
      const b = byte();
      n |= (b & 0x7f) << shift;
      if (!(b & 0x80)) return n;
    }
  };
  // (`at += vec()` would add to the position from before the count was read.)
  const signatures = vec();
  at += signatures * 64; // the Ed25519 signatures
  const message = Buffer.from(wire.subarray(at));
  const start = at;
  const signers = byte();
  at += 2;
  const keys: PublicKey[] = [];
  for (let n = vec(); n > 0; n--) keys.push(new PublicKey(wire.subarray(at, (at += 32))));
  at += 32; // the blockhash
  const found: Attestation[] = [];
  for (let n = vec(); n > 0; n--) {
    const program = keys[byte()];
    if (!program) throw new Error("pq: not a legacy transaction");
    const accounts = vec();
    at += accounts; // their indexes, one byte each
    const len = vec();
    const data = wire.subarray(at, at + len);
    if (program.equals(PROGRAM_ID) && data[0] === TAG.attest && len > ATTEST_HEADER_LEN) {
      const signer = new PublicKey(data.subarray(2, 34));
      found.push({
        signer,
        scheme: data[1]!,
        keyHash: Buffer.from(data.subarray(34, ATTEST_HEADER_LEN)),
        signature: Buffer.from(data.subarray(ATTEST_HEADER_LEN)),
        signsTheTransaction: keys.slice(0, signers).some((k) => k.equals(signer)),
      } as Attestation);
      // What was signed has every attestation's signature zero.
      message.fill(0, at - start + ATTEST_HEADER_LEN, at - start + len);
    }
    at += len;
  }
  if (at !== wire.length) throw new Error("pq: not a legacy transaction");
  const digest = sha256(MESSAGE_DOMAIN, message);
  for (const a of found) a.digest = signingDigest(digest, a.signer, a.keyHash);
  return { messageDigest: digest, signers: keys.slice(0, signers), attestations: found };
}
