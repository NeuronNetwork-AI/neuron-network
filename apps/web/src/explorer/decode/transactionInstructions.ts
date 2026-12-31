import type { Transaction } from "../rpc/parseTransaction.ts";
import { decodeInstruction } from "./instruction.ts";
import type { Known } from "./instruction.ts";
import type { Instruction } from "./instructionShape.ts";
import { transactionKeys } from "./txKeys.ts";

export function instructionsOf(transaction: Transaction, known: Known): Instruction[] {
  const { keys } = transactionKeys(transaction);
  return transaction.message.instructions.map((raw) => decodeInstruction(raw, keys, known));
}
