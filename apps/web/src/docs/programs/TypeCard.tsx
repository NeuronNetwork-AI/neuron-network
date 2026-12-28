import { CellCode } from "../frame/CellCode.tsx";
import { DocsTable } from "../frame/DocsTable.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { DocText } from "./DocText.tsx";
import type { Field } from "./idl.ts";
import { InlineCode } from "./InlineCode.tsx";
import type { AnchoredType } from "./programOutline.ts";

const FIELDS_HEAD = tableRow("Field", "Type", "Notes");

function fieldRow({ name, type, docs }: Field) {
  return tableRow(
    <CellCode name={name} />,
    <span className="type">{type}</span>,
    <DocText text={docs} Code={CellCode} />,
  );
}

type TypeCardProps = {
  readonly type: AnchoredType;
};

export function TypeCard({ type: { id, name, docs, fields } }: TypeCardProps) {
  return (
    <details className="ref">
      <summary>
        <h4 id={id}>{name}</h4>
      </summary>
      {docs && (
        <p>
          <DocText text={docs} Code={InlineCode} />
        </p>
      )}
      {fields.length > 0 && <DocsTable head={FIELDS_HEAD} rows={fields.map(fieldRow)} />}
    </details>
  );
}
