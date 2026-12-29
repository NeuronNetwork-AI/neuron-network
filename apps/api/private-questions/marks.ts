import { toBase64 } from "../../../packages/private-question/relay/index.ts";
import type { SignedBy, WrongMark } from "../../../packages/private-question/relay/index.ts";

const writtenOut = ({ machine, statement, signature }: SignedBy) => ({
  machine,
  statement: { question: toBase64(statement.question), answer: toBase64(statement.answer), rest: toBase64(statement.rest) },
  signature: toBase64(signature),
});

export const evidenceOf = ({ wrong, agreed }: WrongMark) => ({ type: "wrong", wrong: writtenOut(wrong), agreed: agreed.map(writtenOut) });
