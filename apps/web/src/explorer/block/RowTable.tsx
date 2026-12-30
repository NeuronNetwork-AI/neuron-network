import { num } from "../format/numbers.ts";
import { TxLink } from "../parts/links.tsx";
import { WhatItDid } from "../parts/pills.tsx";
import { Cell, Table } from "../parts/Table.tsx";
import { More } from "../parts/TxTables.tsx";
import type { FoldedBlockRow } from "./blockRows.ts";

type RowTableProps = {
  readonly rows: readonly FoldedBlockRow[];
  readonly withWho: boolean;
  readonly empty: string;
};

function place({ index, lastIndex, count }: FoldedBlockRow): string {
  return count > 1 ? `${index + 1}–${lastIndex + 1}` : String(index + 1);
}

function row(each: FoldedBlockRow, withWho: boolean) {
  return (
    <tr key={each.index}>
      <Cell label="#">{place(each)}</Cell>
      <Cell label="What it did" cls="wide">
        <WhatItDid described={each.described} failed={Boolean(each.failure)} />
      </Cell>
      {withWho && <Cell label="Who">{each.speaker ?? <span className="muted">—</span>}</Cell>}
      <Cell label="Compute used" cls="num">
        {num(each.computeUnits)}
      </Cell>
      <Cell label="Transaction">
        <TxLink signature={each.signature} />
        <More count={each.count - 1} />
      </Cell>
    </tr>
  );
}

export function RowTable({ rows, withWho, empty }: RowTableProps) {
  const heads = [
    "#",
    "What it did",
    ...(withWho ? ["Who"] : []),
    { text: "Compute used", cls: "num" } as const,
    "Transaction",
  ];
  return <Table heads={heads} rows={rows.map((each) => row(each, withWho))} empty={empty} />;
}
