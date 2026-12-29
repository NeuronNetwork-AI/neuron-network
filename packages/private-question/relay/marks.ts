import { sameBytes } from "../bytes.ts";
import type { SignedBy, TwoSigned, WrongMark } from "./orders.ts";

export function agree([one, other]: TwoSigned): boolean {
  const [first, second] = [one.statement, other.statement];
  return sameBytes(first.question, second.question) && sameBytes(first.answer, second.answer) && sameBytes(first.rest, second.rest);
}

function answeredWrongly({ statement }: SignedBy, [{ statement: agreed }]: TwoSigned): boolean {
  return sameBytes(statement.question, agreed.question) && !sameBytes(statement.answer, agreed.answer);
}

export const wrongMarks = (disagreements: readonly TwoSigned[], agreed: TwoSigned): WrongMark[] =>
  disagreements
    .flat()
    .filter((signed) => answeredWrongly(signed, agreed))
    .map((wrong) => ({ wrong, agreed }));
