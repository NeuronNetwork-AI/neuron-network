import { isRecord } from "../../server/records.ts";
import { parseAnswer } from "./parseAnswer.ts";
import type { Answer } from "./parseAnswer.ts";
import { parseTransaction } from "./parseTransaction.ts";
import type { Transaction } from "./parseTransaction.ts";
import { allRead, listOrNone, naturalOr, parseText, textOr } from "./shapes.ts";

export type NeuronBlock = {
  readonly stateRoot: string;
  readonly txRoot: string;
  readonly laneRoot: string | undefined;
  readonly answers: readonly Answer[];
};

export type Block = {
  readonly blockTime: number | undefined;
  readonly blockhash: string;
  readonly previousBlockhash: string;
  readonly parentSlot: number | undefined;
  readonly blockHeight: number | undefined;
  readonly transactions: readonly Transaction[];
  readonly signatures: readonly string[];
  readonly neuron: NeuronBlock | "none";
};

function parseNeuron(neuron: unknown): NeuronBlock | "none" | null {
  if (neuron === undefined || neuron === null) return "none";
  if (!isRecord(neuron)) return null;
  const shape = {
    stateRoot: textOr(neuron["stateRoot"], ""),
    txRoot: textOr(neuron["txRoot"], ""),
    laneRoot: textOr(neuron["laneRoot"], undefined),
    answers: listOrNone(neuron["answers"], parseAnswer),
  };
  return allRead(shape) ? shape : null;
}

export function parseBlock(result: unknown): Block | null {
  if (!isRecord(result)) return null;
  const shape = {
    blockTime: naturalOr(result["blockTime"], undefined),
    blockhash: textOr(result["blockhash"], ""),
    previousBlockhash: textOr(result["previousBlockhash"], ""),
    parentSlot: naturalOr(result["parentSlot"], undefined),
    blockHeight: naturalOr(result["blockHeight"], undefined),
    transactions: listOrNone(result["transactions"], parseTransaction),
    signatures: listOrNone(result["signatures"], parseText),
    neuron: parseNeuron(result["neuron"]),
  };
  return allRead(shape) ? shape : null;
}

export function answersOf(block: Block): readonly Answer[] {
  return block.neuron === "none" ? [] : block.neuron.answers;
}
