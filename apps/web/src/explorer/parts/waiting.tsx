import type { ReactNode } from "react";
import { Cell, headText, Table } from "./Table.tsx";
import type { Head } from "./Table.tsx";

export function Sk({ width }: { readonly width: string }) {
  return <i className="sk" style={{ width }} aria-hidden="true" />;
}

export function Wait({ children }: { readonly children: ReactNode }) {
  return <span className="wait">{children}</span>;
}

const WIDE_WIDTHS = ["82%", "64%", "74%"];

function SkCell({ head, row }: { readonly head: Head; readonly row: number }) {
  const name = headText(head);
  if (name.startsWith("What")) {
    return (
      <Cell label={name} cls="wide">
        <Sk width={WIDE_WIDTHS[row % 3] ?? ""} />
      </Cell>
    );
  }
  const isNumber = typeof head !== "string";
  return (
    <Cell label={name} cls={isNumber ? head.cls : undefined}>
      <Sk width={isNumber ? "3ch" : "8ch"} />
    </Cell>
  );
}

export function SkRows({ heads, count }: { heads: readonly Head[]; count: number }) {
  const rows = Array.from({ length: count }, (_, row) => (
    <tr key={row}>
      {heads.map((head) => (
        <SkCell key={headText(head)} head={head} row={row} />
      ))}
    </tr>
  ));
  return <Table heads={heads} rows={rows} empty="" />;
}
