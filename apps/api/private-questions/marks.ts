import { writeKnown } from "../../../packages/private-question/known/index.ts";
import type { Failure } from "../../../packages/private-question/known/index.ts";
import { toBase64 } from "../../../packages/private-question/relay/index.ts";
import type { SignedBy, WrongMark } from "../../../packages/private-question/relay/index.ts";

const writtenOut = ({ machine, statement, signature }: SignedBy) => ({
  machine,
  statement: { question: toBase64(statement.question), answer: toBase64(statement.answer), rest: toBase64(statement.rest) },
  signature: toBase64(signature),
});

export const evidenceOf = ({ wrong, agreed }: WrongMark) => ({ type: "wrong", wrong: writtenOut(wrong), agreed: agreed.map(writtenOut) });

export const failureOf = ({ question, answer, machine, machines, at, signed }: Failure) => ({ type: "failed-test", known: JSON.parse(writeKnown({ question, answer })), machines, at, wrong: writtenOut({ machine, ...signed }) });
