import { instructionsOf } from "../decode/transactionInstructions.ts";
import { llmSaid } from "../decode/llmSaid.ts";
import type { Reading } from "../reading.ts";
import type { Transaction } from "../rpc/parseTransaction.ts";
import type { PhaseItem, StepPhases } from "./phaseTypes.ts";
import type { SlotBlock } from "./turnBlocks.ts";

type Stage = "prompt" | "reading" | "writing" | "finished" | "trimmed";
const PROMPTS = ["StartSession", "StartSessionWith", "Append"];

function itemIn(
  reading: Reading,
  session: string | undefined,
  slot: number,
  transaction: Transaction,
): PhaseItem[] {
  const { known } = reading;
  const instruction = instructionsOf(transaction, known).find((each) =>
    known.directory.isLlm(each.programId),
  );
  if (!instruction || instruction.accounts[0]?.key !== session) return [];
  const said = llmSaid(transaction.meta.logs, known.directory);
  const signature = transaction.signatures[0] ?? "";
  return [{ slot, signature, instruction, said, answer: undefined }];
}

function stageOf({ instruction, said }: PhaseItem): Stage | null {
  const name = instruction?.name ?? "";
  if (PROMPTS.includes(name)) return "prompt";
  if (name === "Rewind") return "trimmed";
  if (name !== "Step") return null;
  if (said && said.tokens > 0) return "writing";
  return said?.done ? "finished" : "reading";
}

export function groupSteps(
  reading: Reading,
  session: string | undefined,
  blocks: readonly SlotBlock[],
): StepPhases {
  const items = blocks.flatMap(({ slot, block }) =>
    (block?.transactions ?? []).flatMap((tx) => itemIn(reading, session, slot, tx)),
  );
  const at = (stage: Stage) => items.filter((item) => stageOf(item) === stage);
  return {
    kind: "steps",
    prompt: at("prompt"),
    reading: at("reading"),
    writing: at("writing"),
    finished: at("finished"),
    trimmed: at("trimmed"),
  };
}
