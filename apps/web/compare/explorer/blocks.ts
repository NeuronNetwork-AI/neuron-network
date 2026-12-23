import { transaction } from "../../src/explorer/testing/transactions.ts";
import { address } from "../../src/explorer/testing/bytes.ts";
import { saidLogs, startSession, step, ask } from "./instructions.ts";
import { CONVERSATION, HEAD, SERVER, SESSION, signature, timeOf } from "./words.ts";

export const PROMPT_SLOT = 980;

function steps(slot: number, lane: boolean) {
  const at = (instructions: Parameters<typeof transaction>[0]["instructions"], tag: number) => ({
    ...transaction({ signer: SERVER, instructions, signature: signature(tag) }),
    slot,
    blockTime: timeOf(slot),
  });
  if (lane) return slot === PROMPT_SLOT ? [at(ask(), 1)] : [];
  if (slot === PROMPT_SLOT) return [at([startSession(SESSION)], 1)];
  if (slot < PROMPT_SLOT || slot > 992) return [];
  const words = slot > 986 ? ' "Hello' : "";
  return [0, 1].map((i) => ({
    ...transaction({
      signer: SERVER,
      instructions: [step(SESSION)],
      logs: saidLogs(words),
      signature: signature(slot + i),
    }),
    slot,
    blockTime: timeOf(slot),
  }));
}

const answer = {
  conversation: CONVERSATION,
  requestSlot: PROMPT_SLOT,
  tokens: [1, 2, 3],
  text: 'Once upon a time, "Hello friend."<|im_end|>',
  ended: "turn",
};

function neuronOf(slot: number, lane: boolean) {
  const roots = { stateRoot: "a1".repeat(32), txRoot: "b2".repeat(32) };
  if (!lane) return { ...roots, answers: [] };
  const answers = slot === PROMPT_SLOT + 2 ? [answer] : [];
  return { ...roots, laneRoot: "c3".repeat(32), answers };
}

export function blockOf(slot: number, lane: boolean, details: string) {
  const transactions = steps(slot, lane);
  const shared = {
    blockTime: timeOf(slot),
    blockhash: address(90),
    previousBlockhash: address(91),
    parentSlot: slot - 1,
    blockHeight: slot - 3,
    neuron: neuronOf(slot, lane),
  };
  if (details === "full") return { ...shared, transactions };
  if (details === "none") return shared;
  return { ...shared, signatures: transactions.map((each) => each.transaction.signatures[0]) };
}

export const slotsBetween = (first: number, last: number) =>
  Array.from({ length: Math.max(0, Math.min(last, HEAD) - first + 1) }, (_, i) => first + i);
