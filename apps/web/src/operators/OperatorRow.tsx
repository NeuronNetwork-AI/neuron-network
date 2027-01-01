import type { ChainModel } from "./chainModels.ts";
import { isUnlinked, isWorking, jobOf, keyOf, machineOf } from "./listRows.ts";
import type { Row } from "./listRows.ts";
import { JOB_NAMES } from "./jobNames.ts";
import { OlderVersion } from "./OlderVersion.tsx";
import { ResultMark } from "./ResultMark.tsx";
import { markOf, workOf } from "./rowCells.ts";
import { modelsOfRow } from "./rowModels.ts";
import { shortKey } from "./wording.ts";

type OperatorRowProps = {
  readonly row: Row;
  readonly models: readonly ChainModel[];
  readonly onOpen: (row: Row) => void;
};

function toneOf(row: Row): string | undefined {
  if (row.kind === "pending") return "is-joining";
  return isWorking(row) ? undefined : "is-quiet";
}

export function OperatorRow({ row, models, onOpen }: OperatorRowProps) {
  const key = keyOf(row);
  const work = workOf(row, models);
  const shownModels = modelsOfRow(row, models);
  return (
    <tr className={toneOf(row)} onClick={() => onOpen(row)}>
      <td data-label="Operator">
        <button type="button" className="key" title={`${key}: see its numbers`}>
          {shortKey(key)}
        </button>
        <OlderVersion machine={machineOf(row)} />
      </td>
      <td data-label="Job">
        {JOB_NAMES[jobOf(row)]}
        {shownModels && <span className="job__models">{shownModels}</span>}
        {isUnlinked(row) && <span className="job__link">Not linked to a wallet</span>}
      </td>
      <td data-label="Work" className="num">
        {work && <span className="">{work.total}</span>}
        {work?.lines.map((line) => (
          <span className="res__at" key={line}>
            {line}
          </span>
        ))}
      </td>
      <td data-label="Status">
        <ResultMark mark={markOf(row)} />
      </td>
    </tr>
  );
}
