import { num, plural, q16, sol } from "../format/numbers.ts";
import { pubkey, textFields } from "../decode/value.ts";
import type { Field } from "../decode/value.ts";
import type { Conversation } from "../rpc/parseConversation.ts";
import { blockPart, plain } from "./parts.ts";
import type { Sentence } from "./parts.ts";

const STORY =
  "The story's conversation on the model lane. Every turn, our server adds the next question here and asks the model, and the chain writes the answer into a block.";
const ANY =
  "A conversation on the model lane. Its owner adds words and asks the model, and the chain writes each answer into a block.";

function stateSentence({ status, requestSlot, lastAnswerSlot }: Conversation): Sentence {
  if (status === "waiting" && requestSlot !== undefined) {
    const rest = " is waiting for its answer, which the chain writes into one of the next blocks.";
    return [plain(" A question asked in block "), blockPart(requestSlot), plain(rest)];
  }
  if (!lastAnswerSlot) return [];
  return [plain(" Its last answer is in block "), blockPart(lastAnswerSlot), plain(".")];
}

export function conversationSentence(
  conversation: Conversation | null,
  isStory: boolean,
): Sentence {
  const lead = plain(isStory ? STORY : ANY);
  if (!conversation) return [lead];
  const held = plural(conversation.tokens.length, "word piece");
  const holds = ` It holds ${held} of the ${num(conversation.capacity)} it has room for.`;
  return [lead, plain(holds), ...stateSentence(conversation)];
}

export function conversationFields(conversation: Conversation): Field[] {
  const { status, tokens, capacity, model, owner, sampling, balance } = conversation;
  const { tempQ16, minPQ16 } = sampling;
  const picks =
    tempQ16 === 0
      ? "Greedy: always the likeliest next word"
      : `Temperature ${q16(tempQ16)}, min-p ${q16(minPQ16)}, seeded`;
  return [
    ...textFields({
      status: status === "waiting" ? "Waiting for an answer" : "Ready for the next question",
      holds: `${num(tokens.length)} word pieces`,
      room: `${num(capacity)} word pieces`,
    }),
    { name: "model", value: pubkey(model) },
    { name: "owner", value: pubkey(owner) },
    ...textFields({ sampling: picks, balance: sol(balance) }),
  ];
}
