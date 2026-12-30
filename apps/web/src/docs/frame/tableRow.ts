import type { ReactNode } from "react";

export function tableRow(...cells: readonly ReactNode[]): readonly ReactNode[] {
  return cells;
}
