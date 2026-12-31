import { modelInstruction } from "../decode/instruction.ts";
import { instructionsOf } from "../decode/transactionInstructions.ts";
import { llmSaid } from "../decode/llmSaid.ts";
import type { Instruction } from "../decode/instructionShape.ts";
import { DEVNET } from "../network/endpoint.ts";
import { isLive } from "../reading.ts";
import type { Reading, TxSummary } from "../reading.ts";
import { MAX_TX_VERSION, resultOf } from "../rpc/client.ts";
import { parseTransaction } from "../rpc/parseTransaction.ts";
import type { Transaction } from "../rpc/parseTransaction.ts";

const PAUSE_MS = 1200;

export type Pause = (ms: number) => Promise<void>;

function nameStoryServer(reading: Reading, instruction: Instruction | undefined): void {
  const authority = instruction?.accounts[2]?.key;
  if (isLive(reading) && instruction?.name === "StartSession" && authority) {
    reading.known.directory.nameIfUnnamed(authority, "The story's server");
  }
}

function summaryOf(reading: Reading, transaction: Transaction): TxSummary {
  const { known } = reading;
  const said = llmSaid(transaction.meta.logs, known.directory);
  const instruction = modelInstruction(instructionsOf(transaction, known), known.directory);
  nameStoryServer(reading, instruction);
  const { blockTime, slot, meta } = transaction;
  return { instruction, said, failure: meta.failure, blockTime, slot };
}

async function fetchChunk(reading: Reading, signatures: readonly string[]): Promise<void> {
  const options = { encoding: "json", maxSupportedTransactionVersion: MAX_TX_VERSION };
  const got = await reading.rpc.batch(
    signatures.map((signature) => ["getTransaction", [signature, options]] as const),
  );
  signatures.forEach((signature, i) => {
    const transaction = parseTransaction(resultOf(got[i]));
    if (transaction) {
      reading.caches.summaries.set(signature, summaryOf(reading, transaction));
    }
  });
}

export async function summarize(
  reading: Reading,
  signatures: readonly string[],
  pause: Pause,
): Promise<(TxSummary | undefined)[]> {
  const { summaries } = reading.caches;
  const missing = signatures.filter((signature) => !summaries.has(signature));
  const size = reading.endpoint === DEVNET ? 5 : 25;
  for (let i = 0; i < missing.length; i += size) {
    if (i) await pause(PAUSE_MS);
    try {
      await fetchChunk(reading, missing.slice(i, i + size));
    } catch {
      break;
    }
  }
  return signatures.map((signature) => summaries.get(signature));
}
