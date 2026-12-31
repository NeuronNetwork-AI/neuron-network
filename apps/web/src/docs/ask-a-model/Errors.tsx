import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { ERRORS } from "./sections.ts";

const ERRORS_HEAD = tableRow("Code", "What happened");
const ERRORS_ROWS = [
  tableRow(
    <code>no-such-model</code>,
    <>
      The address is not one of the chain&apos;s models. <code>lane.models()</code> lists them.
    </>,
  ),
  tableRow(
    <code>not-enough-funds</code>,
    "The wallet has not enough SOL. Add test funds and ask again.",
  ),
  tableRow(
    <code>question-too-long</code>,
    "The question, with room for the answer, does not fit in what the conversation holds.",
  ),
  tableRow(<code>chain-unreachable</code>, "The chain did not answer at the address you gave."),
  tableRow(
    <code>answer-timeout</code>,
    "The question was taken, but its answer did not arrive in time.",
  ),
  tableRow(<code>no-answer</code>, "The request expired or was cancelled, with no answer."),
  tableRow(
    <code>refused</code>,
    "The chain turned the transaction down; the message has its reason.",
  ),
];

export function Errors() {
  return (
    <>
      <Heading section={ERRORS} />
      <p>
        Every error is a <code>LaneError</code> with a <code>code</code> and a message that says
        what happened.
      </p>
      <DocsTable head={ERRORS_HEAD} rows={ERRORS_ROWS} />
    </>
  );
}
