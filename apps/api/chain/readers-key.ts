import path from "node:path";
import { LAMPORTS_PER_SOL, SystemProgram } from "@solana/web3.js";
import { keypairIn, openKeys } from "./key-files.ts";
import type { Client, Llm, Log, Node } from "./ports.ts";

const LOW_LAMPORTS = 100 * LAMPORTS_PER_SOL;
const TOP_UP_LAMPORTS = 1000 * LAMPORTS_PER_SOL;
const RESEND_MS = 30_000;

type ReadersGiven = { node: Node; llm: Llm; work: string; isPostQuantum: boolean; client: Client; log: Log };

export async function openReadersKey({ node, llm, work, isPostQuantum, client, log }: ReadersGiven): Promise<Llm> {
  const dir = openKeys(work);
  const owner = keypairIn(path.join(dir, "chats.json"));
  const { maxTxBytes, pollMs, pq, stepPayer } = llm;
  const readers = new client.Llm(node.connection, owner, node.program, llm.info, { maxTxBytes, pollMs, pq, ...(stepPayer === llm.payer ? {} : { stepPayer }) });
  if ((await node.connection.getBalance(owner.publicKey, "processed")) < LOW_LAMPORTS) {
    const transfer = SystemProgram.transfer({ fromPubkey: node.payer.publicKey, toPubkey: owner.publicKey, lamports: TOP_UP_LAMPORTS });
    await llm.sendAll([() => [[transfer]]], "fund the key readers' chats are written under", { resendMs: RESEND_MS });
  }
  if (isPostQuantum) await readers.requirePq(owner, client.pq.PqKey.readOrCreate(path.join(dir, "chats.pq.json")));
  log(`readers' chats are written under ${owner.publicKey.toBase58()}; the story's key stays on this node's own cards`);
  return readers;
}
