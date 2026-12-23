import { Transaction } from "@solana/web3.js";
import type { Connection, PublicKey } from "@solana/web3.js";
import { PROGRAM_ID } from "../../../packages/lane-client/lane.cjs";
import { callNode } from "./lane-node.ts";
import { readRules } from "./lane-rules.ts";

const ANNOUNCE = { tag: 7, bytes: 65, accounts: 4 };
const RETRACT = { tag: 8, bytes: 1, accounts: 3 };
const TEXT_MAX_CHARS = 1800;
const SEND_MS = 10_000;
const READ_ONLY = { code: -32601, message: "Method not found: this endpoint is read-only" };

export const NOTICE_METHODS: ReadonlySet<string> = new Set(["getLatestBlockhash", "isBlockhashValid"]);

function isNotice(wire: Buffer, authority: PublicKey): boolean {
  try {
    const tx = Transaction.from(wire);
    const [signer] = tx.signatures;
    const [instruction] = tx.instructions;
    if (!signer || !instruction || tx.signatures.length !== 1 || tx.instructions.length !== 1 || !signer.publicKey.equals(authority)) return false;
    const { data, keys, programId } = instruction;
    const isKnown = [ANNOUNCE, RETRACT].some(({ tag, bytes, accounts }) => data[0] === tag && data.length === bytes && keys.length === accounts);
    return programId.equals(PROGRAM_ID) && isKnown && tx.verifySignatures();
  } catch {
    return false;
  }
}

function wireOf(params: unknown): Buffer | null {
  const [text, options] = (Array.isArray(params) ? params : []) as [unknown?, { encoding?: unknown }?];
  if (typeof text !== "string" || text.length > TEXT_MAX_CHARS || options?.encoding !== "base64") return null;
  return Buffer.from(text, "base64");
}

export async function sendNotice(connection: Connection, params: unknown): Promise<object> {
  const wire = wireOf(params);
  const authority = wire && (await readRules(connection))?.authority;
  if (!authority || !isNotice(wire, authority)) return { error: READ_ONLY };
  const { result, error } = await callNode<string>(connection.rpcEndpoint, "sendTransaction", [wire.toString("base64"), { encoding: "base64", preflightCommitment: "processed" }], SEND_MS);
  return error ? { error } : { result };
}
