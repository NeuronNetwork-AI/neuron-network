import { plural } from "../format/numbers.ts";
import type { LanePhases, PhaseItem, StepPhases } from "../live/phaseTypes.ts";
import { chatQuestion } from "../story/chat.ts";
import type { PromptOf } from "./describeLane.ts";
import type { Tone } from "./describeLane.ts";
import { answerText, sayAnswer } from "./answers.ts";
import { muted, plain, quote, said } from "./parts.ts";
import type { Part, Sentence } from "./parts.ts";

export type Stage = {
  readonly kind: string;
  readonly tone: Tone;
  readonly transactions: number | "none";
  readonly firstSlot: number;
  readonly lastSlot: number;
  readonly what: Sentence;
  readonly firstSignature: string | undefined;
};

export type PhaseTable = { readonly stages: readonly Stage[]; readonly note: string | undefined };

type Draft = {
  readonly kind: string;
  readonly tone: Tone;
  readonly items: readonly PhaseItem[];
  readonly what: Sentence;
};

function stageOf({ kind, tone, items, what }: Draft): Stage[] {
  const [first] = items;
  const last = items.at(-1);
  if (!first || !last) return [];
  const slots = { firstSlot: first.slot, lastSlot: last.slot };
  const answered = kind === "Answered";
  const transactions = answered ? ("none" as const) : items.length;
  const firstSignature = answered ? undefined : first.signature;
  return [{ kind, tone, what, ...slots, transactions, firstSignature }];
}

function promptDraft({ prompt: items }: StepPhases, promptOf: PromptOf): Draft {
  const instruction = items[0]?.instruction;
  const text = instruction ? promptOf(instruction) : null;
  const isStart = instruction?.name === "StartSession";
  const question = instruction && !isStart ? chatQuestion(text) : null;
  if (question) {
    const rest = ". Only the question is new: the story before it is already in the session.";
    const what = [plain("Asked the model "), said(`“${question}”`), plain(rest)];
    return { kind: "Asked", tone: "neuron", items, what };
  }
  const length = instruction?.prompt;
  const size = length ? `, ${plural(length.length, "word piece")} long` : "";
  const what: Part[] = [plain(`Sent the story so far to the model${size}.`)];
  if (text) what.push(plain(" "), said(`“…${text.replace(/\s+/g, " ").slice(-60)}”`, true));
  return { kind: "Prompt", tone: "neuron", items, what };
}

function writingDraft({ writing: items }: StepPhases): Draft {
  const written = items.map((item) => item.said?.text ?? "").join("");
  const tokens = items.reduce((sum, item) => sum + (item.said?.tokens ?? 0), 0);
  const lead = plain(`Wrote ${plural(tokens, "word piece")}: `);
  return { kind: "Writing", tone: "ok", items, what: [lead, ...quote(written, 400)] };
}

function quietDraft(kind: string, items: readonly PhaseItem[], words: string): Draft {
  return { kind, tone: "muted", items, what: [plain(words)] };
}

function stepNote(phases: StepPhases, shared: boolean): string | undefined {
  if (phases.finished.length === 0) return undefined;
  return shared
    ? "A Step that lands after the answer is finished finds nothing to do. Words the model wrote past the line are taken back (Trimmed)."
    : "The terminal sends the same number of Steps every turn. Once the line is finished, the rest have nothing left to do. The model also writes a few words past the closing quote, which the story leaves out.";
}

export function stepStages(phases: StepPhases, shared: boolean, promptOf: PromptOf): PhaseTable {
  const reading = shared
    ? "Ran the model's layers, on the question and then on each new word. Writing a word piece takes eight of these, and only the last one writes it."
    : "Ran the prompt through the model's layers. No words come out yet.";
  const trimmed =
    "Took back the words the line didn't use (or a draw that came out empty or repeated a line), so the story the model reads holds only what was shown.";
  const drafts = [
    promptDraft(phases, promptOf),
    quietDraft("Reading", phases.reading, reading),
    writingDraft(phases),
    quietDraft("Done", phases.finished, "The line was already finished, so these did nothing."),
    quietDraft("Trimmed", phases.trimmed, trimmed),
  ];
  return { stages: drafts.flatMap(stageOf), note: stepNote(phases, shared) };
}

function laneAskedDraft({ prompt: items }: LanePhases, promptOf: PromptOf): Draft {
  const instruction = items[0]?.instruction;
  const question = instruction ? chatQuestion(promptOf(instruction)) : null;
  const lead = question
    ? [plain("Asked the model "), said(`“${question}”`)]
    : [plain("Asked the model the next question")];
  const how =
    items.length > 1
      ? `${plural(items.length, "time")}, one transaction each: an answer that came out empty or repeated a line was drawn again.`
      : "in one transaction, which adds the question and asks for the answer.";
  const rest = plain(` ${how} The story before it is already in the conversation.`);
  return { kind: "Asked", tone: "neuron", items, what: [...lead, rest] };
}

function answeredDraft({ answered: items, prompt }: LanePhases): Draft {
  const answer = items.at(-1)?.answer;
  const last = prompt.length > 1 ? " (the last answer)" : "";
  const what = answer
    ? [
        plain(
          `The chain ran the model and wrote ${plural(answer.tokens.length, "word piece")} into the block${last}: `,
        ),
        ...sayAnswer(answerText(answer), 400),
      ]
    : [muted("")];
  return { kind: "Answered", tone: "ok", items, what };
}

export function laneStages(phases: LanePhases, promptOf: PromptOf): PhaseTable {
  const trimmed =
    "Took back the words the line didn't use, so the story the model reads holds only what was shown.";
  const drafts = [
    laneAskedDraft(phases, promptOf),
    answeredDraft(phases),
    quietDraft("Trimmed", phases.trimmed, trimmed),
  ];
  const note =
    phases.answered.length > 0
      ? "An answer has no transaction of its own. It is part of the block, and every node that runs the block again writes the same words."
      : undefined;
  return { stages: drafts.flatMap(stageOf), note };
}
