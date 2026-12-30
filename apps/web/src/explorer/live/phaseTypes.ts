import type { Instruction } from "../decode/instructionShape.ts";
import type { Said } from "../decode/llmSaid.ts";
import type { Answer } from "../rpc/parseAnswer.ts";

export type PhaseItem = {
  readonly slot: number;
  readonly signature: string;
  readonly instruction: Instruction | undefined;
  readonly said: Said | undefined;
  readonly answer: Answer | undefined;
};

export type StepPhases = {
  readonly kind: "steps";
  readonly prompt: readonly PhaseItem[];
  readonly reading: readonly PhaseItem[];
  readonly writing: readonly PhaseItem[];
  readonly finished: readonly PhaseItem[];
  readonly trimmed: readonly PhaseItem[];
};

export type LanePhases = {
  readonly kind: "lane";
  readonly prompt: readonly PhaseItem[];
  readonly answered: readonly PhaseItem[];
  readonly trimmed: readonly PhaseItem[];
};

export type Phases = StepPhases | LanePhases;
