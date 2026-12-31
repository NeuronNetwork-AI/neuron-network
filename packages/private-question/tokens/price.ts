import type { LockedQuestion } from "../locked-question.ts";
import { PrivateQuestionError } from "../errors.ts";
import { QUESTION_SIZES } from "../padding.ts";

const TOKENS_FOR_EACH_SIZE = [1, 2, 3, 5] as const;
const SEAL_BYTES = 16;

export const MOST_TOKENS = Math.max(...TOKENS_FOR_EACH_SIZE);

const lettersFor = (bytes: number): number => Math.ceil(bytes / 3) * 4;

export function priceOf({ body }: Pick<LockedQuestion, "body">): number {
  const tokens = TOKENS_FOR_EACH_SIZE[QUESTION_SIZES.findIndex((size) => body.length <= lettersFor(size + SEAL_BYTES))];
  if (tokens === undefined) throw new PrivateQuestionError("question-too-long");
  return tokens;
}
