import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { SETTLEMENT, EVENTS } from "./sections.ts";

const SETTLEMENT_HEAD = tableRow("Export", "Description");
const SETTLEMENT_ROWS = [
  tableRow(
    <code>nextSettlementChain(prev, checkpoint)</code>,
    "Fold one checkpoint into the chain",
  ),
  tableRow(
    <code>rewindSettlementChain(prev, checkpoint)</code>,
    "Fold an admin rewind into the chain",
  ),
  tableRow(
    <code>replaySettlementChain(records)</code>,
    <>
      Replay <code>CheckpointPosted</code> and <code>Rewound</code> (
      <code>{"{ rewind: true }"}</code>) events; must equal <code>RollupState.chain</code>
    </>,
  ),
];

function SettlementSection() {
  return (
    <>
      <Heading section={SETTLEMENT} />
      <DocsTable head={SETTLEMENT_HEAD} rows={SETTLEMENT_ROWS} />
    </>
  );
}

function EventsSection() {
  return (
    <>
      <Heading section={EVENTS} />
      <p>
        <code>cpiEventsOf(connection, program, signature)</code> decodes events a program emitted
        with Anchor&apos;s <code>emit_cpi!</code>, from the transaction&apos;s inner instructions.{" "}
        <code>neuron_allowance</code> uses CPI events because logs are capped per transaction and
        could be padded to hide a spend. Only successful transactions and inner instructions
        addressed to the program itself are read.
      </p>
    </>
  );
}

export function Settlement() {
  return (
    <>
      <SettlementSection />
      <EventsSection />
    </>
  );
}
