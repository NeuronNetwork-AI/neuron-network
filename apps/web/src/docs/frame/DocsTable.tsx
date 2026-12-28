import type { ReactNode } from "react";
import { Scroller } from "../../page/Scroller.tsx";

type DocsTableProps = {
  readonly head?: readonly ReactNode[];
  readonly rows: readonly (readonly ReactNode[])[];
};

function labelOf(cell: ReactNode): string | undefined {
  return typeof cell === "string" ? cell : undefined;
}

export function DocsTable({ head, rows }: DocsTableProps) {
  return (
    <Scroller tag="table" className="table--stack">
      {head && (
        <thead>
          <tr>
            {head.map((cell, column) => (
              <th key={column}>{cell}</th>
            ))}
          </tr>
        </thead>
      )}
      <tbody>
        {rows.map((cells, row) => (
          <tr key={row}>
            {cells.map((cell, column) => (
              <td key={column} data-label={labelOf(head?.[column])}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </Scroller>
  );
}
