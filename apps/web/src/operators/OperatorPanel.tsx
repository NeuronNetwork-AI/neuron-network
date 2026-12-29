import { useState } from "react";
import { EmptyList } from "./EmptyList.tsx";
import { JOB_NAMES } from "./jobNames.ts";
import { ListNote } from "./ListNote.tsx";
import { jobOf, keyOf, pageOf } from "./listRows.ts";
import type { Row } from "./listRows.ts";
import { viewOf } from "./listView.ts";
import { factsOf } from "./operatorFacts.ts";
import type { OpenedOperator } from "./OperatorInfo.tsx";
import { OperatorTable } from "./OperatorTable.tsx";
import { Pager } from "./Pager.tsx";
import { useOperatorList } from "./useOperatorList.ts";

function usePaging(rows: readonly Row[]) {
  const [asked, turnTo] = useState(1);
  const page = pageOf(rows, asked);
  if (rows.length > 0 && page.at !== asked) turnTo(page.at);
  return { ...page, turnTo };
}

type OperatorPanelProps = {
  readonly onJoin: () => void;
  readonly onOpen: (opened: OpenedOperator) => void;
};

export function OperatorPanel({ onJoin, onOpen }: OperatorPanelProps) {
  const { list, retry } = useOperatorList();
  const view = viewOf(list);
  const page = usePaging(view.rows);
  const open = (row: Row) =>
    onOpen({ key: keyOf(row), job: JOB_NAMES[jobOf(row)], facts: factsOf(row, view) });
  return (
    <section className="card panel" aria-labelledby="list-h">
      <div className="panel__top">
        <h2 className="panel__h" id="list-h">
          Operators
        </h2>
        <p className="caption" hidden={view.counts === null}>
          {view.counts}
        </p>
      </div>
      <div className={view.hasRows ? "rows" : "rows is-waiting"} hidden={!view.isTableShown}>
        <OperatorTable rows={page.rows} models={view.models} onOpen={open} />
      </div>
      <Pager at={page.at} pages={page.pages} isDrawn={view.hasRows} onTurn={page.turnTo} />
      <EmptyList isShown={view.isEmpty} onJoin={onJoin} />
      <ListNote list={list} onRetry={retry} />
      <p className="panel__fine" hidden={view.more === null}>
        {view.more}
      </p>
      <p className="panel__fine" hidden={!view.hasRows}>
        Open an operator to see its numbers.
      </p>
    </section>
  );
}
