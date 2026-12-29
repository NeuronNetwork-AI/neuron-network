import type { Reading } from "../reading.ts";
import { MAX_TX_VERSION, resultOf } from "../rpc/client.ts";
import type { RpcAnswer } from "../rpc/client.ts";
import type { Answer } from "../rpc/parseAnswer.ts";
import { answersOf, parseBlock } from "../rpc/parseBlock.ts";
import { answerIn } from "../words/answers.ts";

export type FoundAnswer = { readonly slot: number; readonly answer: Answer };

const SEARCHED_BLOCKS = 12;

const answersIn = (slot: number) =>
  [
    "getBlock",
    [
      slot,
      {
        transactionDetails: "none",
        rewards: false,
        maxSupportedTransactionVersion: MAX_TX_VERSION,
      },
    ],
  ] as const;

async function fetchBlocks(reading: Reading, slots: number[]): Promise<RpcAnswer[] | null> {
  try {
    return await reading.rpc.batch(slots.map(answersIn));
  } catch {
    return null;
  }
}

export async function laneAnswer(
  reading: Reading,
  conversation: string,
  asked: number,
  hint: number | undefined,
): Promise<FoundAnswer | null> {
  if (!conversation) return null;
  const slots =
    hint === undefined ? Array.from({ length: SEARCHED_BLOCKS }, (_, i) => asked + 1 + i) : [hint];
  const got = await fetchBlocks(reading, slots);
  if (!got) return null;
  reading.check();
  for (const [i, slot] of slots.entries()) {
    const block = parseBlock(resultOf(got[i]));
    const answer = block ? answerIn(answersOf(block), conversation, asked) : undefined;
    if (answer) return { slot, answer };
  }
  return null;
}
