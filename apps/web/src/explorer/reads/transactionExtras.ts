import type { Instruction } from "../decode/instructionShape.ts";
import { laneAnswer } from "../live/laneAnswer.ts";
import type { FoundAnswer } from "../live/laneAnswer.ts";
import { onLane, promptOf } from "../reading.ts";
import type { Reading } from "../reading.ts";
import { loadVocab } from "../story/loadVocab.ts";
import { tokensText } from "../story/tokensText.ts";
import type { TransactionContext } from "./transactionContext.ts";

export type Asked = {
  readonly words: string | null;
  readonly answer: FoundAnswer | null;
};

async function wordsSent(
  reading: Reading,
  prompt: readonly number[],
  model: string | undefined,
): Promise<string | null> {
  if (model === undefined) return null;
  try {
    const source = { rpc: reading.rpc, vocabs: reading.caches.vocabs };
    return tokensText(prompt, await loadVocab(source, model));
  } catch {
    return null;
  }
}

async function laneAsked(
  reading: Reading,
  { transaction, turn }: TransactionContext,
  instruction: Instruction,
): Promise<Asked> {
  const model = onLane(reading) ? reading.chain?.model : undefined;
  const words = instruction.prompt ? await wordsSent(reading, instruction.prompt, model) : null;
  const conversation = instruction.accounts[0]?.key ?? "";
  const { slot } = transaction;
  const answer =
    slot === undefined ? null : await laneAnswer(reading, conversation, slot, turn?.answerSlot);
  return { words, answer };
}

export async function whatWasAsked(reading: Reading, context: TransactionContext): Promise<Asked> {
  const { instruction } = context;
  if (instruction?.name === "StartSession") {
    const model = instruction.accounts[1]?.key;
    const words = await wordsSent(reading, instruction.prompt ?? [], model);
    return { words, answer: null };
  }
  if (instruction?.lane && instruction.name === "Ask") {
    return laneAsked(reading, context, instruction);
  }
  return { words: instruction ? promptOf(reading)(instruction) : null, answer: null };
}
