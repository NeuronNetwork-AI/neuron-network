import { num } from "../format/numbers.ts";
import type { PhaseTable, Stage } from "../words/phaseStages.ts";
import { BlockLink, TxLink } from "./links.tsx";
import { Cell, Table } from "./Table.tsx";
import type { Head } from "./Table.tsx";
import { Words } from "./Words.tsx";

export const PHASE_HEADS: readonly Head[] = [
  "Stage",
  { text: "Transactions", cls: "num" },
  "Blocks",
  "What happened",
  "First one",
];

function Range({ firstSlot, lastSlot }: Stage) {
  if (firstSlot === lastSlot) return <BlockLink slot={firstSlot} />;
  return (
    <>
      <BlockLink slot={firstSlot} /> to <BlockLink slot={lastSlot} />
    </>
  );
}

function stageRow(stage: Stage) {
  const { kind, tone, transactions, what, firstSignature } = stage;
  return (
    <tr key={kind}>
      <Cell label="Stage">
        <span className={`pill pill--${tone} kind`}>{kind}</span>
      </Cell>
      <Cell label="Transactions" cls="num">
        {transactions === "none" ? <span className="muted">none</span> : num(transactions)}
      </Cell>
      <Cell label="Blocks">
        <Range {...stage} />
      </Cell>
      <Cell label="What happened" cls="wide">
        <Words parts={what} />
      </Cell>
      <Cell label="First one">
        {firstSignature === undefined ? (
          <span className="muted">part of the block</span>
        ) : (
          <TxLink signature={firstSignature} kept={4} />
        )}
      </Cell>
    </tr>
  );
}

export function PhaseTableView({ table }: { readonly table: PhaseTable }) {
  return (
    <>
      <Table
        heads={PHASE_HEADS}
        rows={table.stages.map(stageRow)}
        empty="This line's transactions aren't available yet."
      />
      {table.note && <p className="fine panel__pad">{table.note}</p>}
    </>
  );
}
