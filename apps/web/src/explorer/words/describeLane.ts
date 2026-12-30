import type { Instruction } from "../decode/instructionShape.ts";
import { plural } from "../format/numbers.ts";
import { chatQuestion } from "../story/chat.ts";
import { muted, plain, said } from "./parts.ts";
import type { Part } from "./parts.ts";

export type Tone = "muted" | "neuron" | "ok";
export type Described = {
  readonly kind: string;
  readonly tone: Tone;
  readonly parts: readonly Part[];
};

export type PromptOf = (instruction: Instruction) => string | null;

export function described(kind: string, tone: Tone, ...parts: Part[]): Described {
  return { kind, tone, parts };
}

function describeAsk(instruction: Instruction, promptOf: PromptOf): Described {
  const question = chatQuestion(promptOf(instruction));
  const first = instruction.opened ? "Opened a conversation and asked" : "Asked the model";
  if (question) {
    return described("Asked", "neuron", plain(`${first} `), said(`“${question}”`));
  }
  const { prompt } = instruction;
  if (!prompt) return described("Asked", "neuron", plain(`${first} to answer`));
  const size = muted(`(${plural(prompt.length, "word piece")})`);
  return described("Asked", "neuron", plain(`${first} the next question `), size);
}

function rewound(keep: number): string {
  if (keep === 0) return "Cleared the conversation to start again";
  return `Took the conversation back to its first ${plural(keep, "word piece")}`;
}

const FIXED: ReadonlyMap<string, Described> = new Map(
  (
    [
      ["Open", "Opened", "Opened a conversation with the model"],
      ["Cancel", "Called off", "Called off a question before it was answered"],
      ["Withdraw", "Withdrew", "Took SOL back out of the conversation"],
      ["Close", "Closed", "Closed a conversation and returned its deposit"],
    ] as const
  ).map(([name, kind, words]) => [name, described(kind, "muted", plain(words))]),
);

export function describeLane(instruction: Instruction, promptOf: PromptOf): Described {
  const { name, prompt, keep, plain: meaning } = instruction;
  if (name === "Ask") return describeAsk(instruction, promptOf);
  if (name === "Add") {
    const words = `Added ${plural(prompt?.length ?? 0, "word piece")} to the conversation`;
    return described("Added", "muted", plain(words));
  }
  if (name === "Rewind") return described("Trimmed", "muted", plain(rewound(keep ?? 0)));
  return FIXED.get(name) ?? described("Other", "muted", plain(meaning || name));
}
