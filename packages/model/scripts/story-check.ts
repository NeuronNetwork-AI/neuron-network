// End-to-end check of a story session for a chat model: a local neuron-node with the model
// placed at genesis, a scripted story appended turn by turn (packages/model-client/session.ts), and the same
// script run on the host by `neuron-llm chat`. Every reply must match, token for token.
//
//   node packages/model/scripts/story-check.ts [--model smollm2-360m-instruct] [--turns 3] [--max-new 24] [--stepper] [--pq | --pq-upgrade]
//
// --stepper: a separate key that controls nothing pays for the Steps, as on the live chain;
// the check then also counts who signed what.
//
// --pq: the chain has post-quantum keys from genesis. The story's key and a voice each register
// an ML-DSA-44 key and require it, and both sign every turn with both kinds of key (implies
// --stepper: Steps carry no such signature). The check then reads those transactions back and
// verifies each attestation itself, and makes sure the chain refuses the story key's Ed25519
// signature on its own.
//
// --pq-upgrade: the same on a chain that starts without the keys. After the first turn the node
// is stopped and started again asking for them, the way the live chain takes them on, and the
// story carries on in the same session (needs --turns 2 or more).
//
// Needs the converted model (neuron-llm convert --hf smollm2-360m-instruct --ctx 2048), the
// node (cargo build --release -p neuron-node) and the program (npm run model:build-programs).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { startLocalNode, Llm, CHAIN, CLI, chatInfo, Encoder, ChatModel, StorySession, pq } from "../../model-client/index.ts";
import type { LocalNode } from "../../model-client/index.ts";
import { found, nextArg } from "./options.ts";

type Keys = { story: pq.PqKey; voice: pq.PqKey };
type RawTransaction = { transaction: [wire: string, encoding: string] };

const MODEL = nextArg("model", "smollm2-360m-instruct");
const TURNS = Number(nextArg("turns", 3));
const MAX_NEW = Number(nextArg("max-new", 24));
const PQ_UPGRADE = process.argv.includes("--pq-upgrade");
const PQ = PQ_UPGRADE || process.argv.includes("--pq");
const STEPPER = PQ || process.argv.includes("--stepper");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const script = {
  system: "You write a children's story about three friends: Lily, a curious girl who loves the stars; Ben, a brave boy who likes to build things; and Max, a funny dog who loves to play. Each answer is one or two short sentences that move the story along.",
  turns: ["The story begins: One snowy morning, the three friends went outside. What happens first?", "What does Ben say to Lily?", "What does Lily say back to Ben?", "What does Max do?"].slice(0, TURNS),
  max_new: MAX_NEW,
  temp: 1.0,
  min_p: 0.1,
  seed: 11,
  repeat: 1.15,
  repeat_window: 64,
};

/** One JSON-RPC call, for what web3.js doesn't pass through as it is (a transaction's raw bytes). */
async function rpc<Result>(url: string, method: string, params: unknown[]): Promise<Result> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = (await r.json()) as { result: Result; error?: { message: string } };
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}

/**
 * What --pq promises, checked from outside the chain's own verifier: every transaction the
 * voice signed carries an attestation by the story's key and one by the voice's, each of which
 * verifies here against the public key in the signer's record; the chain refuses the story
 * key's Ed25519 signature on its own; and Steps carry no attestation. Returns whether all hold.
 */
async function checkKeys(node: LocalNode, voice: Keypair, keys: Keys, stepPayer: Keypair, turnsSigned: number): Promise<boolean> {
  const conn = node.connection;
  const who: [name: string, address: PublicKey, key: pq.PqKey][] = [
    ["the story's key", node.payer.publicKey, keys.story],
    ["the voice", voice.publicKey, keys.voice],
  ];
  let ok = true;
  const fail = (why: string) => {
    ok = false;
    console.log(`POST-QUANTUM KEYS: ${why}`);
  };
  const records = new Map<string, pq.PqRecord>();
  for (const [name, address, key] of who) {
    const record = await pq.readRecord(conn, address);
    if (!record || !record.required || !record.publicKey.equals(key.publicKey)) fail(`${name} has no required record with its key`);
    else records.set(address.toBase58(), record);
  }
  if (!ok) return false;
  // The voice signed its own registration, the switch to required, and each turn since.
  const signed = await conn.getSignaturesForAddress(voice.publicKey, { limit: 1000 });
  if (signed.length !== 2 + turnsSigned || signed.some((s) => s.err)) fail(`the voice signed ${signed.length} transactions (${signed.filter((s) => s.err).length} failed), expected ${2 + turnsSigned}`);
  let verified = 0;
  for (const { signature } of signed) {
    const tx = await rpc<RawTransaction>(node.url, "getTransaction", [signature, { encoding: "base64", maxSupportedTransactionVersion: 0 }]);
    const { attestations } = pq.attestationsOf(Buffer.from(tx.transaction[0], "base64"));
    for (const [name, address] of who) {
      const record = found(records.get(address.toBase58()));
      const [mine, ...others] = attestations.filter((a) => a.signer.equals(address));
      if (!mine || others.length > 0 || !mine.signsTheTransaction || !mine.keyHash.equals(record.keyHash)) fail(`${signature}: no attestation by ${name}'s registered key`);
      else if (!pq.verify(record.publicKey, mine.digest, mine.signature)) fail(`${signature}: the attestation by ${name} doesn't verify`);
      else verified++;
    }
    for (const a of attestations) {
      const key = found(records.get(a.signer.toBase58())).publicKey;
      // The same signature over anything else must not verify: flip one bit of what was signed.
      const other = Buffer.from(a.digest);
      other.writeUInt8(other.readUInt8(0) ^ 1, 0);
      if (pq.verify(key, other, a.signature)) fail(`${signature}: an attestation verifies for a different message`);
      // Nor as another signer's: each signature is for the one signer it names.
      if (attestations.some((b) => b !== a && pq.verify(key, b.digest, a.signature))) fail(`${signature}: an attestation verifies for a second signer`);
    }
  }
  // The story key with its Ed25519 signature alone, as a forger of that signature would send it.
  const plain = new Transaction({ feePayer: node.payer.publicKey, recentBlockhash: (await conn.getLatestBlockhash()).blockhash });
  plain.add(SystemProgram.transfer({ fromPubkey: node.payer.publicKey, toPubkey: voice.publicKey, lamports: 1 }));
  plain.sign(node.payer);
  const refusals: string[] = [];
  for (const skipPreflight of [false, true]) {
    try {
      await conn.sendRawTransaction(plain.serialize(), { skipPreflight });
      fail("the chain took a transaction from the story's key without its post-quantum signature");
    } catch (e) {
      const said = /\S+ requires its post-quantum key[^.\n]*/.exec((e as Error).message);
      if (said) refusals.push(said[0]);
      else fail(`refused for another reason: ${(e as Error).message}`);
    }
  }
  // The same transfer with an attestation that names the story's key and was signed by
  // another: an Attest being there isn't enough, its signature has to be the key's.
  const impostor = pq.PqKey.generate();
  const forged = new Transaction({ feePayer: node.payer.publicKey, recentBlockhash: (await conn.getLatestBlockhash()).blockhash });
  forged.add(SystemProgram.transfer({ fromPubkey: node.payer.publicKey, toPubkey: voice.publicKey, lamports: 1 }), pq.attestIx(node.payer.publicKey, keys.story));
  pq.attest(forged, new Map([[node.payer.publicKey.toBase58(), { keyHash: keys.story.keyHash, sign: (digest) => impostor.sign(digest) }]]));
  let forgery: string | null = null;
  try {
    await conn.sendRawTransaction(pq.signedWire(forged, [node.payer]), { skipPreflight: true });
    fail("the chain took an attestation for the story's key that another key signed");
  } catch (e) {
    forgery = /the post-quantum signature for \S+ doesn't verify/.exec((e as Error).message)?.[0] ?? null;
    if (!forgery) fail(`the forged attestation was refused for another reason: ${(e as Error).message}`);
  }
  if ((await conn.getBalance(voice.publicKey, "processed")) !== 0) fail("the voice was paid by a transaction that should have been refused");
  // Steps are the Step payer's, with nothing but its Ed25519 signature: its newest 25
  // transactions are all ones it paid for itself (so Steps, not the transfer that funded it)
  // and carry no attestation.
  const steps = (await conn.getSignaturesForAddress(stepPayer.publicKey, { limit: 25 })).filter((s) => !s.err);
  let bare = 0;
  for (const { signature } of steps) {
    const tx = await rpc<RawTransaction>(node.url, "getTransaction", [signature, { encoding: "base64", maxSupportedTransactionVersion: 0 }]);
    const read = pq.attestationsOf(Buffer.from(tx.transaction[0], "base64"));
    if (read.signers.length === 1 && read.signers[0]?.equals(stepPayer.publicKey) && read.attestations.length === 0) bare++;
  }
  if (steps.length !== 25 || bare !== steps.length) fail(`of the Step payer's newest ${steps.length} transactions (25 expected), ${bare} are its own with no attestation`);
  if (ok) {
    console.log(`post-quantum keys: ${signed.length} transactions carry both keys' ML-DSA-44 signatures and all ${verified} verify here, against the public keys on the chain`);
    console.log(`the chain refuses the story key's Ed25519 signature alone: "${refusals[0]}"`);
    console.log(`and an attestation for it signed by another key: "${forgery}"`);
    console.log(`the newest ${steps.length} transactions of the Step payer are its own, with one Ed25519 signature and no attestation`);
  }
  return ok;
}

async function main() {
  if (PQ_UPGRADE && TURNS < 2) throw new Error("--pq-upgrade needs --turns 2 or more: the upgrade happens after the first turn");
  const info = chatInfo(MODEL);
  console.log(`${info.name}: ${info.blob_len} bytes in ${info.parts.length} accounts at genesis; session of ${info.max_seq} positions, cache in ${info.kv_parts.length} parts`);
  const address = Keypair.generate().publicKey;
  const work = path.join(CHAIN, "target/story-check");
  // Always a new chain, also when it is kept across the restart of --pq-upgrade.
  fs.rmSync(work, { recursive: true, force: true });
  const start = (postQuantumKeys: boolean) =>
    startLocalNode({ work, programSo: path.join(CHAIN, "target/deploy/neuron_llm_rollup.so"), blockTimeMs: 50, models: [{ path: info.blob, address }], keep: PQ_UPGRADE, postQuantumKeys, bigModels: !!info.big_models, wideModels: !!info.wide_models });
  const t0 = Date.now();
  let node = await start(PQ && !PQ_UPGRADE);
  console.log(`node up in ${((Date.now() - t0) / 1000).toFixed(1)} s at ${node.url}${info.big_models ? `, a chain with room for big${info.wide_models ? " and wide" : ""} models` : ""}${node.postQuantumFrom === null ? "" : ", with post-quantum keys from genesis"}`);
  const enc = new Encoder(MODEL);
  try {
    const stepPayer = STEPPER ? Keypair.generate() : null;
    const voice = PQ ? Keypair.generate() : null;
    const connect = () => new Llm(node.connection, node.payer, node.program, info, { maxTxBytes: 64 * 1024, ...(stepPayer ? { stepPayer } : {}) });
    let llm = connect();
    let keys: Keys | null = null; // the post-quantum keys, once the chain has them
    let cosigners: Keypair[] = [];
    let turnsSigned = 0;
    const takeKeys = async (voice: Keypair): Promise<Keys> => {
      await pq.load();
      const from = found(node.postQuantumFrom);
      // The block at `postQuantumFrom` is the first with the keys program.
      while ((await node.connection.getSlot("processed")) < from) await sleep(50);
      if (!(await pq.isActive(node.connection))) throw new Error("the keys program isn't on the chain");
      const made = { story: pq.PqKey.generate(), voice: pq.PqKey.generate() };
      // The story's key first: once it is required it signs everything with both, the
      // voice's registration (which it pays for) included.
      await llm.requirePq(node.payer, made.story);
      await llm.requirePq(voice, made.voice);
      cosigners = [voice];
      return made;
    };
    if (voice && !PQ_UPGRADE) keys = await takeKeys(voice);
    if (stepPayer) console.log(`Steps are paid by ${stepPayer.publicKey.toBase58()}, funded with ${(await llm.fundStepPayer()) / 1e9} SOL`);
    let model = await ChatModel.at(info, node.program, address);
    // The model's chat format (`neuron-llm chat-info`): what follows BOS, and how a reply opens.
    const [open, replyOpen] = [info.chat_first ?? "system\n", info.chat_reply ?? ""];
    const first = [info.bos, ...(await enc.encode(`${open}${script.system}<|im_end|>\n<|im_start|>user\n${script.turns[0]}<|im_end|>\n<|im_start|>assistant\n${replyOpen}`))];
    let story: StorySession = await StorySession.create(llm, model, { prompt: first, maxNew: MAX_NEW, sampling: { temp: script.temp, minP: script.min_p, seed: script.seed, repeat: script.repeat, repeatWindow: script.repeat_window }, cosigners });
    turnsSigned += cosigners.length;
    const onChain: string[] = [];
    let steps = 0;
    let appends = 0; // by the payer on the chain's current run (what --stepper counts)
    for (const [i, turn] of script.turns.entries()) {
      if (PQ_UPGRADE && i === 1) {
        // Stop the node and start it again asking for the upgrade: the same chain, the same
        // session, and from the next block the keys.
        const tip = await node.connection.getSlot("processed");
        node.stop();
        await node.done;
        node = await start(true);
        if (node.fresh || node.postQuantumFrom === null || node.postQuantumFrom <= tip) throw new Error(`the chain didn't carry on with the upgrade (fresh ${node.fresh}, keys from ${node.postQuantumFrom}, tip was ${tip})`);
        console.log(`node restarted; the chain was at slot ${tip} and has post-quantum keys from slot ${node.postQuantumFrom} (genesis ${node.genesis.genesis_blockhash}, version ${node.genesis.version})`);
        llm = connect();
        model = await ChatModel.at(info, node.program, address);
        story = await StorySession.attach(llm, model, story.session);
        keys = await takeKeys(found(voice));
      }
      if (i > 0) {
        await story.append(await enc.encode(`<|im_end|>\n<|im_start|>user\n${turn}<|im_end|>\n<|im_start|>assistant\n${replyOpen}`), MAX_NEW, cosigners);
        turnsSigned += cosigners.length;
        appends++;
      }
      const r = await story.run();
      const reply = story.text(r.tokens).trim();
      onChain.push(reply);
      steps += r.sent;
      console.log(`user: ${turn}\nchain: ${reply}   (${r.tokens.length} tokens, ${r.sent} Steps in ${r.slots[1] - r.slots[0] + 1} blocks, ${(r.ms / 1000).toFixed(1)} s; ${r.nTokens} positions)`);
    }
    // Before the session closes: its close is one more transaction by the story's key.
    const keysOk = PQ ? await checkKeys(node, found(voice), found(keys), found(stepPayer), turnsSigned) : true;
    await story.close();
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "story-check-")), "script.json");
    fs.writeFileSync(file, JSON.stringify(script));
    const host = execFileSync(CLI, ["chat", "--hf", MODEL, "--ctx", String(info.seq_len), "--script", file], { maxBuffer: 64 << 20 }).toString();
    // A reply may run over several lines: it ends where the host reports its timing.
    const replies = [...host.matchAll(/^reply: ([\s\S]*?)( \[cut at the limit\])?\s+\(\d+ tokens in [^\n]*$/gm)].map((m) => found(m[1]).trim());
    const same = replies.length === onChain.length && replies.every((r, i) => r === onChain[i]);
    // The host converts the model as it runs; the chain holds the file converted earlier. If
    // the converter (or the model's balance file) changed in between, they are two models.
    const hostBlob = (host.match(/^blob: ([0-9a-f]{64})$/m) || [])[1];
    if (hostBlob && hostBlob !== info.sha256) {
      console.log(`the converted model on disk (${info.sha256.slice(0, 16)}…) is not what the converter makes now (${hostBlob.slice(0, 16)}…); convert it again: neuron-llm convert --hf ${MODEL} --ctx ${info.seq_len}`);
    }
    console.log(same ? `every reply matches the host (${replies.length} turns)` : `MISMATCH\nhost:\n${replies.join("\n")}`);
    let split = true;
    if (stepPayer) {
      // The payer signs the transfer to the Step payer, the session's accounts (the head, then
      // two cache parts at a time), its start, an append per later turn and its close; with
      // post-quantum keys also four transactions that register and require the two keys.
      // Every Step is the Step payer's.
      const count = async (key: PublicKey) => (await node.connection.getSignaturesForAddress(key, { limit: 1000 })).length;
      const [byPayer, byStepper] = [await count(node.payer.publicKey), await count(stepPayer.publicKey)];
      const expected = 1 + 1 + Math.ceil(info.kv_parts.length / 2) + 1 + appends + 1 + (PQ ? 4 : 0);
      // A node that restarted (--pq-upgrade) lists what it has indexed since, which is no
      // more than the whole run: there the count is a ceiling. One Step paid by the payer by
      // mistake means hundreds, far over it.
      const payerOk = PQ_UPGRADE ? byPayer <= expected : byPayer === expected;
      // The transfer names the Step payer too, so it shows under both keys.
      split = payerOk && byStepper >= 2 && byStepper <= steps + 1;
      console.log(`${split ? "the payer signed" : "WRONG SPLIT: the payer signed"} ${byPayer} transactions (${PQ_UPGRADE ? "at most " : ""}${expected} expected); the Step payer paid for ${byStepper === 1000 ? "at least " : ""}${byStepper - 1} of the ${steps} Steps sent`);
    }
    process.exitCode = same && split && keysOk ? 0 : 1;
  } finally {
    enc.close();
    node.stop();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
