import { modelInstruction } from "../decode/instruction.ts";
import { instructionsOf } from "../decode/transactionInstructions.ts";
import { llmSaid } from "../decode/llmSaid.ts";
import type { Said } from "../decode/llmSaid.ts";
import type { Instruction } from "../decode/instructionShape.ts";
import type { Turn } from "../live/parseTurn.ts";
import { speaker, turnAt } from "../live/turns.ts";
import { describeContext, isLive, liveNow, onLane, promptOf } from "../reading.ts";
import type { Reading } from "../reading.ts";
import { answersOf } from "../rpc/parseBlock.ts";
import type { Block } from "../rpc/parseBlock.ts";
import type { Transaction } from "../rpc/parseTransaction.ts";
import { blockSentence } from "../words/blockSentence.ts";
import { describe } from "../words/describe.ts";
import type { Described } from "../words/describeLane.ts";
import { muted } from "../words/parts.ts";
import type { Sentence } from "../words/parts.ts";
import { fetchBlock } from "./fetchBlock.ts";

export type BlockTransaction = {
  readonly transaction: Transaction;
  readonly instruction: Instruction | undefined;
  readonly said: Said | undefined;
  readonly programs: readonly string[];
};

export type BlockRow = {
  readonly index: number;
  readonly signature: string;
  readonly described: Described;
  readonly speaker: string | undefined;
  readonly computeUnits: number;
  readonly failure: string | undefined;
};

export type BlockReport = {
  readonly slot: number;
  readonly block: Block;
  readonly sentence: Sentence;
  readonly rows: readonly BlockRow[];
  readonly computeUnits: number;
  readonly turn: Turn | undefined;
};

function decoded(reading: Reading, transaction: Transaction): BlockTransaction {
  const { known } = reading;
  const said = llmSaid(transaction.meta.logs, known.directory);
  const instructions = instructionsOf(transaction, known);
  const instruction = modelInstruction(instructions, known.directory);
  const programs = [...new Set(instructions.map((each) => each.label))];
  return { transaction, instruction, said, programs };
}

function otherPrograms({ programs }: BlockTransaction): Described {
  const shown = programs.filter((program) => program !== "Compute Budget").join(", ");
  return { kind: "Other", tone: "muted", parts: [muted(shown || programs.join(", "))] };
}

function rowOf(reading: Reading, each: BlockTransaction, index: number): BlockRow {
  const key = each.instruction?.accounts[0]?.key;
  const { meta, signatures } = each.transaction;
  return {
    index,
    signature: signatures[0] ?? "",
    described: each.instruction ? describe(each, describeContext(reading)) : otherPrograms(each),
    speaker: speaker(liveNow(reading), key)?.name,
    computeUnits: meta.computeUnits,
    failure: meta.failure,
  };
}

function turnOf(reading: Reading, slot: number, block: Block): Turn | undefined {
  if (block.transactions.length === 0 && answersOf(block).length === 0) return undefined;
  return turnAt(liveNow(reading), slot);
}

function sentenceOf(
  reading: Reading,
  slot: number,
  block: Block,
  all: readonly BlockTransaction[],
): Sentence {
  const key = all.find((each) => each.instruction)?.instruction?.accounts[0]?.key;
  return blockSentence({
    slot,
    transactions: all,
    answers: answersOf(block),
    hasLane: block.neuron !== "none" && block.neuron.laneRoot !== undefined,
    turn: turnOf(reading, slot, block),
    speaker: speaker(liveNow(reading), key)?.name,
    onLive: isLive(reading),
    storyConversation: onLane(reading) ? reading.chain?.session : undefined,
    promptOf: promptOf(reading),
  });
}

export async function readBlock(reading: Reading, typed: string): Promise<BlockReport> {
  const { slot, block } = await fetchBlock(reading, typed);
  const all = block.transactions.map((transaction) => decoded(reading, transaction));
  const rows = all.map((each, index) => rowOf(reading, each, index));
  const sentence = sentenceOf(reading, slot, block, all);
  const computeUnits = rows.reduce((sum, row) => sum + row.computeUnits, 0);
  reading.check();
  return { slot, block, sentence, rows, computeUnits, turn: turnOf(reading, slot, block) };
}
