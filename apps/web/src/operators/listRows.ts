import type { Checker } from "./checker.ts";
import type { Job, OperatorList, Pending } from "./operatorList.ts";
import type { Writer } from "./writer.ts";

export const PAGE_SIZE = 25;

export type Row =
  | { readonly kind: "writer"; readonly writer: Writer }
  | { readonly kind: "checker"; readonly checker: Checker }
  | { readonly kind: "pending"; readonly pending: Pending };

export function keyOf(row: Row): string {
  if (row.kind === "writer") return row.writer.key;
  return row.kind === "checker" ? row.checker.key : row.pending.key;
}

export function machineOf(row: Row): Writer | Checker | null {
  if (row.kind === "pending") return null;
  return row.kind === "writer" ? row.writer : row.checker;
}

export function jobOf(row: Row): Job {
  if (row.kind === "pending") return row.pending.job;
  return row.kind === "writer" ? "writes" : "checks";
}

export function isWorking(row: Row): boolean {
  if (row.kind === "writer") return !row.writer.out;
  if (row.kind === "pending") return false;
  return row.checker.active;
}

export function rowsOf({ writers, checkers, pending }: OperatorList): readonly Row[] {
  const listed: Row[] = [
    ...writers.map((writer) => ({ kind: "writer", writer }) as const),
    ...checkers.map((checker) => ({ kind: "checker", checker }) as const),
  ];
  const joining = pending.map((entry) => ({ kind: "pending", pending: entry }) as const);
  return [...listed.filter(isWorking), ...joining, ...listed.filter((row) => !isWorking(row))];
}

export function countersOf({ writers, pending, count, reports }: OperatorList) {
  return {
    operators: writers.length + count,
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
