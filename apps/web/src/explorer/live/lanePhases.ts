import { modelInstruction } from "../decode/instruction.ts";
import { instructionsOf } from "../decode/transactionInstructions.ts";
import type { Reading } from "../reading.ts";
import { answersOf } from "../rpc/parseBlock.ts";
import type { Transaction } from "../rpc/parseTransaction.ts";
import type { LanePhases, PhaseItem } from "./phaseTypes.ts";
import type { Turn } from "./parseTurn.ts";
import type { SlotBlock } from "./turnBlocks.ts";

function itemIn(
  { known }: Reading,
  session: string | undefined,
  slot: number,
  transaction: Transaction,
): PhaseItem[] {
  const instruction = modelInstruction(instructionsOf(transaction, known), known.directory);
  if (!instruction?.lane || instruction.accounts[0]?.key !== session) return [];
  const signature = transaction.signatures[0] ?? "";
  return [{ slot, signature, instruction, said: undefined, answer: undefined }];
}

function answeredIn(
  { slot, block }: SlotBlock,
  session: string | undefined,
  asked: ReadonlySet<number>,
): PhaseItem[] {
  const answers = block ? answersOf(block) : [];
  return answers
    .filter((a) => a.conversation === session && asked.has(a.requestSlot))
    .map((answer) => ({ slot, answer, signature: "", instruction: undefined, said: undefined }));
}

export function groupLane(reading: Reading, turn: Turn, blocks: readonly SlotBlock[]): LanePhases {
  const items = blocks.flatMap(({ slot, block }) =>
    (block?.transactions ?? []).flatMap((tx) => itemIn(reading, turn.session, slot, tx)),
  );
  const lastAsk = turn.slots?.[1] ?? 0;
  const prompt = items.filter((item) => item.instruction?.name === "Ask" && item.slot <= lastAsk);
  const trimmed = items.filter((item) => item.instruction?.name === "Rewind");
  const asked = new Set(prompt.map((item) => item.slot));
  const answered = blocks.flatMap((block) => answeredIn(block, turn.session, asked));
  return { kind: "lane", prompt, answered, trimmed };
}
