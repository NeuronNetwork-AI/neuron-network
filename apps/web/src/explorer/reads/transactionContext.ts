import { attestations } from "../decode/attested.ts";
import { decodeInstruction, modelInstruction } from "../decode/instruction.ts";
import type { Instruction } from "../decode/instructionShape.ts";
import { llmSaid } from "../decode/llmSaid.ts";
import type { Said } from "../decode/llmSaid.ts";
import { transactionKeys } from "../decode/txKeys.ts";
import type { TransactionKeys } from "../decode/txKeys.ts";
import type { Turn } from "../live/parseTurn.ts";
import { speaker, turnAt } from "../live/turns.ts";
import { liveNow } from "../reading.ts";
import type { Reading } from "../reading.ts";
import type { Transaction } from "../rpc/parseTransaction.ts";

export type TopInstruction = {
  readonly instruction: Instruction;
  readonly inner: readonly Instruction[];
};

export type TransactionContext = {
  readonly transaction: Transaction;
  readonly keys: TransactionKeys;
  readonly top: readonly TopInstruction[];
  readonly said: Said | undefined;
  readonly instruction: Instruction | undefined;
  readonly signers: readonly string[];
  readonly attested: ReadonlyMap<string, string>;
  readonly speaker: string | undefined;
  readonly turn: Turn | undefined;
};

function decodedTop(reading: Reading, transaction: Transaction, keys: TransactionKeys) {
  const decode = (raw: Parameters<typeof decodeInstruction>[0]) =>
    decodeInstruction(raw, keys.keys, reading.known);
  const inner = new Map(
    transaction.meta.inner.map((group) => [group.index, group.instructions.map(decode)]),
  );
  return transaction.message.instructions.map((raw, i) => ({
    instruction: decode(raw),
    inner: inner.get(i) ?? [],
  }));
}

function whoAndTurn(
  reading: Reading,
  signature: string,
  { slot }: Transaction,
  instruction: Instruction | undefined,
  signers: readonly string[],
) {
  const chain = liveNow(reading);
  const voice = signers.map((key) => chain?.bySigner.get(key)).find(Boolean);
  const account = speaker(chain, instruction?.accounts[0]?.key);
  const who = account ?? (instruction ? voice : undefined);
  const prompted = chain?.turns.find((turn) => turn.promptTx === signature);
  const there = slot === undefined ? undefined : turnAt(chain, slot);
  const turn = prompted ?? (who && there?.who === who.id ? there : undefined);
  return { speaker: who?.name, turn };
}

export function transactionContext(
  reading: Reading,
  signature: string,
  transaction: Transaction,
): TransactionContext {
  const said = llmSaid(transaction.meta.logs, reading.known.directory);
  const keys = transactionKeys(transaction);
  const top = decodedTop(reading, transaction, keys);
  const instructions = top.map((each) => each.instruction);
  const instruction = modelInstruction(instructions, reading.known.directory);
  const signers = keys.keys.slice(0, transaction.message.header.numRequiredSignatures);
  const trust = {
    failed: transaction.meta.failure !== undefined,
    slot: transaction.slot,
    keysFrom: liveNow(reading)?.keysFrom,
  };
  const attested = attestations(instructions, signers, trust);
  const who = whoAndTurn(reading, signature, transaction, instruction, signers);
  return { transaction, keys, top, said, instruction, signers, attested, ...who };
}
