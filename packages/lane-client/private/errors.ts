import type { LastStep } from "../../private-question/ask/index.ts";
import { PrivateQuestionError } from "../../private-question/errors.ts";
import type { Refusal } from "../../private-question/errors.ts";
import { Refused, Unreachable } from "../../private-question/post.ts";
import { LaneError } from "../errors.ts";
import type { LaneErrorCode } from "../errors.ts";

type NoAnswerWhy = Extract<LastStep, { step: "no-answer" }>["why"];

export const NO_ANSWER: Readonly<Record<NoAnswerWhy, string>> = {
  "bad-group": "The machines this question was locked for changed. Ask again.",
  "line-full": "Too many private questions are waiting. Try again in a few minutes.",
  "no-machines-left": "No two machines are free to answer. Try again in a few minutes.",
  "machines-disagree": "The machines didn't agree on an answer, so there is none. Ask again.",
  unreadable: "The machines couldn't open this question. Ask again.",
};

const CODES: Partial<Record<Refusal, LaneErrorCode>> = {
  "question-too-long": "question-too-long",
  "too-few-machines": "no-machines",
  "too-few-services": "list-unsure",
  "services-disagree": "list-unsure",
};

export function explainPrivate(thrown: unknown): unknown {
  if (thrown instanceof PrivateQuestionError) return new LaneError(CODES[thrown.refusal] ?? "refused", thrown.message, thrown);
  if (thrown instanceof Refused) return new LaneError("refused", thrown.message, thrown);
  if (thrown instanceof Unreachable) return new LaneError("site-unreachable", thrown.message, thrown);
  return thrown;
}

export async function explaining<Result>(work: () => Promise<Result>): Promise<Result> {
  try {
    return await work();
  } catch (thrown) {
    throw explainPrivate(thrown);
  }
}
