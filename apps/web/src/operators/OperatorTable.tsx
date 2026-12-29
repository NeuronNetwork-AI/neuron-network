import type { ChainModel } from "./chainModels.ts";
import { keyOf } from "./listRows.ts";
import type { Row } from "./listRows.ts";
import { OperatorRow } from "./OperatorRow.tsx";

type OperatorTableProps = {
  readonly rows: readonly Row[];
  readonly models: readonly ChainModel[];
  readonly onOpen: (row: Row) => void;
};

function Skeleton({ width }: { readonly width: string }) {
  return <i className="sk" style={{ width }} />;
}

function SkeletonRow() {
  return (
    <tr>
      <td data-label="Operator">
        <Skeleton width="12ch" />
      </td>
      <td data-label="Job">
        <Skeleton width="14ch" />
      </td>
      <td data-label="Work" className="num">
        <Skeleton width="9ch" />
      </td>
      <td data-label="Status">
        <Skeleton width="11ch" />
      </td>
    </tr>
  );
}

export function OperatorTable({ rows, models, onOpen }: OperatorTableProps) {
  return (
    <table className="rows__t">
      <thead>
        <tr>
          <th scope="col">Operator</th>
          <th scope="col">Job</th>
          <th scope="col" className="num">
            Work
          </th>
          <th scope="col">Status</th>
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 && <SkeletonRow />}
        {rows.map((row) => (
          <OperatorRow
            key={`${row.kind} ${keyOf(row)}`}
            row={row}
            models={models}
            onOpen={onOpen}
          />
        ))}
      </tbody>
    </table>
  );
}
