import type { Instruction } from "../decode/instructionShape.ts";
import type { Said } from "../decode/llmSaid.ts";
import { plural } from "../format/numbers.ts";
import { chatQuestion } from "../story/chat.ts";
import { described, describeLane } from "./describeLane.ts";
import type { Described, PromptOf } from "./describeLane.ts";
import { muted, plain, quote, said } from "./parts.ts";

export type DescribeContext = {
  readonly onDevnet: boolean;
  readonly shared: boolean;
  readonly promptOf: PromptOf;
};

export type Summary = {
  readonly instruction: Instruction | undefined;
  readonly said: Said | undefined;
};

function prompted(instruction: Instruction, context: DescribeContext): Described {
  const tail = context.promptOf(instruction)?.replace(/\s+/g, " ").slice(-70);
  const size = plural(instruction.prompt?.length ?? 0, "word piece");
  const parts = [plain("Sent the story so far to the model "), muted(`(${size})`)];
  const ending = tail ? [plain(" "), said(`“…${tail}”`, true)] : [];
  return described("Prompt", "neuron", ...parts, ...ending);
}

function workingWords({ onDevnet, shared }: DescribeContext): string {
  if (onDevnet) return "Ran part of the model. Each word piece takes about two of these on Solana.";
  return shared
    ? "Ran part of the model's layers. Writing a word piece takes eight of these, and only the last one writes it."
    : "Read the prompt into the model. No new word yet.";
}

function stepped(written: Said | undefined, context: DescribeContext): Described {
  if (written && written.tokens > 0) {
    const words = written.text.trim()
      ? quote(written.text)
      : [plain(plural(written.tokens, "word piece"))];
    return described("Wrote", "ok", ...words);
  }
  if (written?.done) {
    const words = "Nothing left to write. The line was already finished.";
    return described("Finished", "muted", muted(words));
  }
  return described("Working", "muted", muted(workingWords(context)));
}

function asked(instruction: Instruction, context: DescribeContext): Described {
  const question = chatQuestion(context.promptOf(instruction));
  const first =
    instruction.name === "StartSessionWith"
      ? "Started the story session and asked"
      : "Asked the model";
  if (question) return described("Asked", "neuron", plain(`${first} `), said(`“${question}”`));
  const size = muted(`(${plural(instruction.prompt?.length ?? 0, "word piece")})`);
  return described("Asked", "neuron", plain(`${first} the next question `), size);
}

const FIXED: ReadonlyMap<string, Described> = new Map(
  (
    [
      [
        "Rewind",
        "Trimmed",
        "muted",
        "Took back the words the line didn't use, so the story keeps only what was shown",
      ],
      ["CloseSession", "Closed", "muted", "Closed a story session and returned its deposit"],
      [
        "CloseModel",
        "Closed",
        "muted",
        "Deleted an unfinished model upload and returned its deposit",
      ],
      ["InitModel", "Setup", "muted", "Created the model account"],
      ["WriteModel", "Upload", "muted", "Uploaded part of the model"],
      ["FinalizeModel", "Locked", "ok", "Checked the model and locked it for good"],
    ] as const
  ).map(([name, kind, tone, words]) => [name, described(kind, tone, plain(words))]),
);

function describeInstruction(
  instruction: Instruction,
  written: Said | undefined,
  context: DescribeContext,
): Described {
  const { name } = instruction;
  if (name === "StartSession") return prompted(instruction, context);
  if (name === "Step") return stepped(written, context);
  if (name === "Append" || name === "StartSessionWith") return asked(instruction, context);
  const meaning = plain(instruction.plain || name);
  return FIXED.get(name) ?? described("Other", "muted", meaning);
}

export function describe(summary: Summary | undefined, context: DescribeContext): Described {
  if (!summary) {
    const words = "Still loading (the network is busy). It fills in on the next refresh.";
    return described("Loading", "muted", muted(words));
  }
  const { instruction } = summary;
  if (!instruction) {
    return described("Other", "muted", muted("Not a language model transaction"));
  }
  if (instruction.lane) return describeLane(instruction, context.promptOf);
  return describeInstruction(instruction, summary.said, context);
}
