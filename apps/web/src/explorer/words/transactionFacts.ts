import type { Instruction } from "../decode/instructionShape.ts";
import type { Said } from "../decode/llmSaid.ts";
import type { Turn } from "../live/parseTurn.ts";
import type { Directory } from "../programs/labels.ts";

export type TransactionFacts = {
  readonly instruction: Instruction | undefined;
  readonly topLevel: readonly Instruction[];
  readonly said: Said | undefined;
  readonly failed: boolean;
  readonly speaker: string | undefined;
  readonly turn: Turn | undefined;
  readonly question: string | null;
  readonly answerSlot: number | undefined;
  readonly returned: number;
  readonly attestedBy: readonly string[];
  readonly voiceNames: ReadonlyMap<string, string>;
  readonly onDevnet: boolean;
  readonly directory: Directory;
  readonly promptOf: (instruction: Instruction) => string | null;
};
