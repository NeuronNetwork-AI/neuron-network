import { plural } from "../format/numbers.ts";
import type { SignatureEntry } from "../rpc/parseAccount.ts";
import type { TxRow } from "../session/txRows.ts";
import { BlockLink, TxLink } from "./links.tsx";
import { Status, WhatItDid } from "./pills.tsx";
import { Cell, Table } from "./Table.tsx";
import { When } from "./When.tsx";

export function More({ count }: { readonly count: number }) {
  if (count === 0) return null;
  return <span className="sub">{`and ${plural(count, "more like it", "more like it")}`}</span>;
}

type Columns = { readonly withWho: boolean; readonly withBlock: boolean };

function Who({ name }: { readonly name: string | undefined }) {
  return <Cell label="Who">{name ?? <span className="muted">—</span>}</Cell>;
}

type RowProps = Columns & { readonly row: TxRow; readonly isNew: boolean };

function Row({ row, isNew, withWho, withBlock }: RowProps) {
  const { entry, described, who, more } = row;
  return (
    <tr className={isNew ? " is-new" : ""}>
      <Cell label="When">
        <When unix={entry.blockTime} />
      </Cell>
      {withWho && <Who name={who} />}
      <Cell label="What it did" cls="wide">
        <WhatItDid described={described} failed={Boolean(entry.failure)} />
      </Cell>
      {withBlock && (
        <Cell label="Block">
          <BlockLink slot={entry.slot} />
        </Cell>
      )}
      <Cell label="Transaction">
        <TxLink signature={entry.signature} />
        <More count={more} />
      </Cell>
    </tr>
  );
}

type TxTableProps = {
  readonly rows: readonly TxRow[];
  readonly fresh?: ReadonlySet<string>;
  readonly withWho?: boolean;
  readonly withBlock?: boolean;
};

export function TxTable({ rows, fresh, withWho = false, withBlock = false }: TxTableProps) {
  const who = withWho && rows.some((row) => row.who);
  const heads = [
    "When",
    ...(who ? ["Who"] : []),
    "What it did",
    ...(withBlock ? ["Block"] : []),
    "Transaction",
  ];
  const drawn = rows.map((row) => (
    <Row
      key={row.key}
      row={row}
      isNew={fresh?.has(row.entry.signature) ?? false}
      withWho={who}
      withBlock={withBlock}
    />
  ));
  return <Table heads={heads} rows={drawn} empty="No transactions yet." />;
}

export function SimpleTxTable({ entries }: { readonly entries: readonly SignatureEntry[] }) {
  const rows = entries.map((entry) => (
    <tr key={entry.signature}>
      <Cell label="Transaction">
        <TxLink signature={entry.signature} />
      </Cell>
      <Cell label="Block">
        <BlockLink slot={entry.slot} />
      </Cell>
      <Cell label="When">
        <When unix={entry.blockTime} />
      </Cell>
      <Cell label="Result">
        <Status failure={entry.failure} />
      </Cell>
    </tr>
  ));
  const heads = ["Transaction", "Block", "When", "Result"];
  return <Table heads={heads} rows={rows} empty="No transactions yet." />;
}
