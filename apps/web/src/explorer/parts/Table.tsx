import type { ReactNode } from "react";

export type Head = string | { readonly text: string; readonly cls: "num" };

export const headText = (head: Head) => (typeof head === "string" ? head : head.text);

type TableProps = {
  readonly heads: readonly Head[];
  readonly empty: ReactNode;
  readonly rows: readonly ReactNode[];
};

export function Table({ heads, empty, rows }: TableProps) {
  if (rows.length === 0) return <p className="empty">{empty}</p>;
  return (
    <div className="ex-scroll">
      <table className="ex-table ex-table--stack">
        <thead>
          <tr>
            {heads.map((head) => (
              <th key={headText(head)} className={typeof head === "string" ? undefined : head.cls}>
                {headText(head)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{rows}</tbody>
      </table>
    </div>
  );
}

type CellProps = {
  readonly label: string;
  readonly cls?: "num" | "wide" | undefined;
  readonly children: ReactNode;
};

export function Cell({ label, cls, children }: CellProps) {
  return (
    <td data-label={label} className={cls}>
      {children}
    </td>
  );
}
