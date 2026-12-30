import type { Answered, LastStep, PrivateConversation, Step } from "../../private-question/ask/index.ts";
import { LaneError } from "../errors.ts";
import { explaining, NO_ANSWER } from "./errors.ts";

export type PrivateAskOptions = { readonly onText?: (text: string) => void; readonly onStartOver?: () => void; readonly signal?: AbortSignal };
export type PrivateAnswer = { readonly text: string; readonly ended: Answered["answer"]["ending"]; readonly proof: Answered };

const isLast = (step: Step): step is LastStep => step.step === "answered" || step.step === "not-proven" || step.step === "no-answer";

function answerFrom(last: LastStep): PrivateAnswer {
  if (last.step === "no-answer") throw new LaneError("no-answer", NO_ANSWER[last.why]);
  if (last.step === "not-proven") throw new LaneError("not-proven", "The answer came without proof that two approved machines gave it. Don't use what was shown, and ask again.");
  const { step: _, ...proof } = last;
  return { text: new TextDecoder().decode(proof.answer.words), ended: proof.answer.ending, proof };
}

type Talk = Pick<PrivateConversation, "ask" | "end">;

export class PrivateLaneConversation {
  readonly #talk: Talk;

  constructor(talk: Talk) {
    this.#talk = talk;
  }

  ask(question: string, { onText, onStartOver, signal = new AbortController().signal }: PrivateAskOptions = {}): Promise<PrivateAnswer> {
    return explaining(async () => {
      for await (const step of this.#talk.ask(question, signal)) {
        if (isLast(step)) return answerFrom(step);
        if (step.step === "words") onText?.(step.text);
        if (step.step === "starts-over") onStartOver?.();
      }
      throw new LaneError("no-answer", "The question ended without an answer. Ask again.");
    });
  }

  end(): void {
    this.#talk.end();
  }
}
