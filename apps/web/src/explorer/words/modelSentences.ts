import type { LaneAccount } from "../decode/laneAccount.ts";
import type { LlmAccount, MemoryAccount } from "../decode/llmAccount.ts";
import type { SessionAccount } from "../decode/llmSessionAccount.ts";
import { num, plural } from "../format/numbers.ts";

export const LANE_ABOUT =
  "The model lane, built into Neuron Network's nodes rather than deployed as a program. A transaction adds words to a conversation and asks the model. The node's engine runs the model and writes the answer into a later block, and every node that runs the block again writes the same words.";

export type Titled = { readonly title: string; readonly words: string };

export function laneSentence(account: Exclude<LaneAccount, { kind: "conversation" }>): Titled {
  if (account.kind === "terms") {
    const words =
      "What the model lane charges for one model, and how long a conversation with it can be. The conversation that asks pays. They were set when the chain started.";
    return { title: "Model's terms", words };
  }
  const words = `The model lane's rules. A question still waiting after ${plural(account.expiry, "block")} can be called off and refunded in full, and the answers in one block can read and write ${num(account.maxPositions)} word pieces at most.`;
  return { title: "Model lane rules", words };
}

function sessionState({ done, total, written }: SessionAccount): string {
  const all = plural(total, "word piece");
  if (done === 0) {
    return `Right now it has ${all}, and the model is writing the next answer: ${num(written)} so far.`;
  }
  if (written === 0) return `Right now it has ${all}, ready for the next turn.`;
  const answer = plural(written, "word piece");
  if (done === 1) return `It has ${all}. The model ended its last answer after ${answer}.`;
  if (done === 2) {
    return `It has ${all}, as many as it has room for. The model wrote ${num(written)} of them.`;
  }
  return `It has ${all}. Its last answer stopped at its length limit, ${answer}.`;
}

function sessionSentence(account: SessionAccount, speaker: string | undefined): Titled {
  const what = speaker
    ? `${speaker}'s story session. Every turn, our server writes ${speaker}'s prompt here and the model adds the line.`
    : "A story session. It holds a prompt, the words the model wrote after it and the model's working memory.";
  return { title: "Story session", words: `${what} ${sessionState(account)}` };
}

export type DescribedModelAccount = Exclude<LlmAccount, MemoryAccount>;

export function llmSentence(account: DescribedModelAccount, speaker: string | undefined): Titled {
  if (account.kind === "session") return sessionSentence(account, speaker);
  if (account.kind === "model") {
    const words = account.locked
      ? `The language model. Its ${num(account.size)} bytes of weights are locked, so nobody can change them. Every story on this network is written with them.`
      : "A language model that's still being uploaded. It can't write until it's checked and locked.";
    return { title: "Language model", words };
  }
  const size = account.fields.find((field) => field.name === "size")?.value;
  const held = size?.kind === "text" ? size.text : "";
  const words = `Part ${num(account.index + 1)} of a language model too big for one account. It holds ${held} of the weights, locked together with the model.`;
  return { title: "Language model part", words };
}

export function llmProgramSentence(onLane: boolean): Titled {
  const words = onLane
    ? "The language model's program, which runs the model one Step at a time. On this chain the story runs on the model lane instead, so it doesn't call this program."
    : "The language model's program, the code that runs the model. Every prompt and every Step transaction calls it.";
  return { title: "Language model program", words };
}
