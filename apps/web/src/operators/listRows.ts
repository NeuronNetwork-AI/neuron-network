import type { Checker } from "./checker.ts";
import type { RowJob } from "./jobNames.ts";
import type { OperatorList, Pending } from "./operatorList.ts";
import type { Writer } from "./writer.ts";

export const PAGE_SIZE = 25;

export type Row =
  | { readonly kind: "writer"; readonly writer: Writer }
  | { readonly kind: "checker"; readonly checker: Checker }
  | { readonly kind: "both"; readonly writer: Writer; readonly checker: Checker }
  | { readonly kind: "pending"; readonly pending: Pending };

export function keyOf(row: Row): string {
  if (row.kind === "pending") return row.pending.key;
  return row.kind === "checker" ? row.checker.key : row.writer.key;
}

export function machineOf(row: Row): Writer | Checker | null {
  if (row.kind === "pending") return null;
  return row.kind === "checker" ? row.checker : row.writer;
}

const JOBS = { writer: "writes", checker: "checks", both: "both" } as const;

export function jobOf(row: Row): RowJob {
  return row.kind === "pending" ? row.pending.job : JOBS[row.kind];
}

export function isWorking(row: Row): boolean {
  if (row.kind === "pending") return false;
  if (row.kind === "checker") return row.checker.active;
  return !row.writer.out || (row.kind === "both" && row.checker.active);
}

export function isUnlinked(row: Row): boolean {
  return row.kind === "checker" && row.checker.linked === false;
}

function machinesOf({ writers, checkers }: OperatorList): Row[] {
  const checking = new Map(checkers.map((checker) => [checker.key, checker]));
  const writing = new Set(writers.map((writer) => writer.key));
  const rowOf = (writer: Writer): Row => {
    const checker = checking.get(writer.key);
    return checker ? { kind: "both", writer, checker } : { kind: "writer", writer };
  };
  return [
    ...writers.map(rowOf),
    ...checkers
      .filter((checker) => !writing.has(checker.key))
      .map((checker) => ({ kind: "checker", checker }) as const),
  ];
}

export function rowsOf(list: OperatorList): readonly Row[] {
  const listed = machinesOf(list);
  const joining = list.pending.map((entry) => ({ kind: "pending", pending: entry }) as const);
  return [...listed.filter(isWorking), ...joining, ...listed.filter((row) => !isWorking(row))];
}

export function countersOf({ writers, checkers, pending, count, reports }: OperatorList) {
  const writing = new Set(writers.map((writer) => writer.key));
  const both = checkers.filter((checker) => writing.has(checker.key)).length;
  return {
    operators: writers.length + count - both,
    joining: pending.length,
    answers: writers.reduce((total, writer) => total + writer.written, 0),
    reports,
  };
}

export function pageOf<Item>(all: readonly Item[], asked: number) {
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const at = Math.min(Math.max(1, asked), pages);
  return { rows: all.slice((at - 1) * PAGE_SIZE, at * PAGE_SIZE), at, pages };
}
