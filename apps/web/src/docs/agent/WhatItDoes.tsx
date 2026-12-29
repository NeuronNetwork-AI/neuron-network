import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { WHAT_IT_DOES } from "./sections.ts";

const WHAT_IT_DOES_HEAD = tableRow("Neuron Agent event", "Neuron");
const WHAT_IT_DOES_ROWS = [
  tableRow(
    <>
      <code>tool.before@v1</code> (veto, runs last)
    </>,
    "Pause blocks every tool. Priced tools are paid from the allowance right before they run, or blocked with a reason the assistant can relay.",
  ),
  tableRow(
    <code>tool.after@v1</code>,
    "Tool receipt: tool, committed args and result, ok, timing, payment",
  ),
  tableRow(
    <code>model.after@v1</code>,
    "Model receipt: provider, model, committed request and output, usage, timing",
  ),
];

export function WhatItDoes() {
  return (
    <>
      <Heading section={WHAT_IT_DOES} />
      <DocsTable head={WHAT_IT_DOES_HEAD} rows={WHAT_IT_DOES_ROWS} />
      <p>
        Receipts are posted in batches to the assistant&apos;s receipt log: every 32 receipts, 10
        seconds after the first queued one, and on shutdown.
      </p>
    </>
  );
}
