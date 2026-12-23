import fs from "node:fs";
import path from "node:path";
import type { Keypair, PublicKey } from "@solana/web3.js";
import { keypairIn, openKeys } from "./key-files.ts";
import type { Client, Llm, Log, Node } from "./ports.ts";

const NEXT_BLOCK_MS = 100;

export type StoryKeys = { from: number; story: PublicKey; steps: PublicKey; voices: Record<string, Keypair> };
type KeysGiven = { node: Node; llm: Llm; work: string; voices: readonly string[]; pq: Client["pq"]; log: Log };

async function blockWithTheProgram({ connection }: Node, from: number, pq: Client["pq"]): Promise<void> {
  while ((await connection.getSlot("processed")) < from) await new Promise((resolve) => setTimeout(resolve, NEXT_BLOCK_MS));
  if (!(await pq.isActive(connection))) throw new Error(`post-quantum keys start at slot ${from} but their program isn't on the chain`);
}

async function refuseLostStoryKey({ connection, payer }: Node, file: string, pq: Client["pq"]): Promise<void> {
  const registered = await pq.readRecord(connection, payer.publicKey);
  const isThere = fs.existsSync(file);
  if (!registered || (isThere && pq.PqKey.read(file).keyHash.equals(registered.keyHash))) return;
  const needed = registered.required ? "The chain requires that key, so without it the story key can sign nothing here. " : "";
  throw new Error(
    `post-quantum keys: the story key ${payer.publicKey.toBase58()} has a post-quantum key registered on this chain, and ${file} ${isThere ? "holds another one" : "is missing"}. ${needed}` +
      "Put the file back (it was made with the chain, in the same directory), or start a new chain.",
  );
}

type Voice = { id: string; signer: Keypair; files: { pair: string; key: string } };

function setAside({ id, signer, files }: Voice, log: Log): void {
  const aside = `.lost-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  for (const file of Object.values(files)) fs.renameSync(file, file + aside);
  log(`post-quantum keys: ${id}'s key ${signer.publicKey.toBase58()} is registered with a post-quantum key that ${files.key} doesn't hold. ${id} gets a new pair; the old files are kept as *${aside}`);
}

async function voiceKey(id: string, dir: string, { node, llm, pq, log }: KeysGiven): Promise<Keypair> {
  const files = { pair: path.join(dir, `voice-${id}.json`), key: path.join(dir, `voice-${id}.pq.json`) };
  const read = async () => {
    const signer = keypairIn(files.pair);
    const key = pq.PqKey.readOrCreate(files.key);
    const registered = await pq.readRecord(node.connection, signer.publicKey);
    return { signer, key, fits: !registered || registered.keyHash.equals(key.keyHash) };
  };
  let kept = await read();
  if (!kept.fits) {
    setAside({ id, signer: kept.signer, files }, log);
    kept = await read();
  }
  if (!kept.fits) throw new Error(`${id}'s new key ${kept.signer.publicKey.toBase58()} already has another post-quantum key registered`);
  await llm.requirePq(kept.signer, kept.key);
  return kept.signer;
}

export async function openStoryKeys(given: KeysGiven): Promise<StoryKeys | null> {
  const { node, llm, work, voices, pq, log } = given;
  const from = node.postQuantumFrom;
  if (from === null) return null;
  await blockWithTheProgram(node, from, pq);
  await pq.load();
  const dir = openKeys(work);
  const storyFile = path.join(dir, "story.pq.json");
  await refuseLostStoryKey(node, storyFile, pq);
  await llm.requirePq(node.payer, pq.PqKey.readOrCreate(storyFile));
  llm.stepPayer = keypairIn(path.join(dir, "steps.json"));
  await llm.fundStepPayer();
  const signers: Record<string, Keypair> = {};
  for (const id of voices) signers[id] = await voiceKey(id, dir, given);
  log(`post-quantum keys: the story key and ${voices.length} voices sign with Ed25519 and ML-DSA-44; Steps are paid by ${llm.stepPayer.publicKey.toBase58()}`);
  return { from, story: node.payer.publicKey, steps: llm.stepPayer.publicKey, voices: signers };
}
