import { Transaction } from "@solana/web3.js";
import type { ConfirmedSignatureInfo, Connection, PublicKey } from "@solana/web3.js";
import { pages } from "../story/index.ts";

const MOST_TRIES = 12;
const FIRST_PAUSE_MS = 750;
const LONGEST_PAUSE_MS = 6_000;
const UNEVEN_MS = 400;
const TOO_MANY_REQUESTS = 429;
const SIGNATURES_AT_ONCE = 1000;

export type Instruction = NonNullable<ReturnType<typeof pages.decodeIx>>;
type NodeAnswer<Result> = { result: Result; error?: { code: number; message: string } | null };
type StoredTransaction = { transaction: [data: string]; blockTime: number | null };
export type ReadTransaction = { blockTime: number | null; instructions: Instruction[]; unread?: true };

const isDefined = <Value>(value: Value | null): value is Value => value !== null;
const pauseAfter = (tries: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, Math.min(FIRST_PAUSE_MS * (tries + 1), LONGEST_PAUSE_MS) + Math.floor(Math.random() * UNEVEN_MS)));
const asksForAPause = ({ error }: NodeAnswer<unknown>): boolean => Boolean(error) && (error?.code === TOO_MANY_REQUESTS || /too many requests/i.test(String(error?.message)));

async function askNode<Result>(url: string, method: string, params: unknown[]): Promise<Result> {
  for (let tries = 0; ; tries++) {
    const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    const answer = response.status === TOO_MANY_REQUESTS ? null : ((await response.json()) as NodeAnswer<Result>);
    if ((!answer || asksForAPause(answer)) && tries < MOST_TRIES) {
      await pauseAfter(tries);
      continue;
    }
    if (!answer) throw new Error(`${method}: the node asks to be read more slowly, and kept asking`);
    if (answer.error) throw new Error(`${method}: ${answer.error.message}`);
    return answer.result;
  }
}

export async function history(connection: Connection, address: PublicKey): Promise<ConfirmedSignatureInfo[]> {
  const found: ConfirmedSignatureInfo[] = [];
  let before: string | undefined;
  for (;;) {
    const batch = await connection.getSignaturesForAddress(address, { ...(before ? { before } : {}), limit: SIGNATURES_AT_ONCE }, "confirmed");
    found.push(...batch.filter(({ err }) => !err));
    if (batch.length < SIGNATURES_AT_ONCE) return found.reverse();
    before = batch.at(-1)?.signature;
  }
}

function parsed(raw: Buffer): Transaction | null {
  try {
    return Transaction.from(raw);
  } catch {
    return null;
  }
}

export async function instructionsOf(url: string, signature: string, programId: PublicKey): Promise<ReadTransaction> {
  const stored = await askNode<StoredTransaction | null>(url, "getTransaction", [signature, { encoding: "base64", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]);
  if (!stored) throw new Error(`Solana doesn't have transaction ${signature} any more`);
  const { blockTime } = stored;
  const transaction = parsed(Buffer.from(stored.transaction[0], "base64"));
  if (!transaction) return { blockTime, instructions: [], unread: true };
  const ours = transaction.instructions.filter((instruction) => instruction.programId.equals(programId));
  return { blockTime, instructions: ours.map(({ data }) => pages.decodeIx(data)).filter(isDefined) };
}
