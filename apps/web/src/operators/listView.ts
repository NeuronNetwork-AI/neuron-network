import { counted } from "../words/counted.ts";
import { countersOf, rowsOf } from "./listRows.ts";
import type { ListState } from "./listState.ts";
import type { OperatorList } from "./operatorList.ts";
import { grouped } from "./wording.ts";

export function countsText(list: OperatorList): string {
  const { operators, joining, answers, reports } = countersOf(list);
  const pending = joining ? ` · ${grouped(joining)} pending` : "";
  const written = `${counted(answers, "answer")} written`;
  const reported = counted(reports, "report");
  return `${counted(operators, "operator")}${pending} · ${written} · ${reported}`;
}

function moreText({ count, checkers }: OperatorList): string | null {
  if (count <= checkers.length) return null;
  const held = grouped(checkers.length);
  return `The list holds ${held} of the ${grouped(count)} that check the chain. The log has them all.`;
}

export function viewOf(state: ListState) {
  const list = state.kind === "listed" ? state.list : null;
  const rows = list ? rowsOf(list) : [];
  const hasRows = rows.length > 0;
  return {
    rows,
    hasRows,
    models: state.kind === "listed" ? state.models : [],
    shownAt: list ? Date.parse(list.at) : 0,
    counts: list ? countsText(list) : null,
    more: list && hasRows ? moreText(list) : null,
    isEmpty: list !== null && !hasRows,
    isTableShown: hasRows || state.kind === "loading",
  };
}
