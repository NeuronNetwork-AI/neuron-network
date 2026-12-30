import type { BlockRow } from "../reads/block.ts";
import { foldRows } from "../words/foldRows.ts";

export type FoldedBlockRow = BlockRow & {
  readonly lastIndex: number;
  readonly count: number;
};

export function foldBlockRows(rows: readonly BlockRow[]): FoldedBlockRow[] {
  const runs = foldRows(rows, ({ described, speaker, failure }) => [
    described,
    speaker,
    Boolean(failure),
  ]);
  return runs.map(({ row, lastIndex, count }) => {
    const run = rows.slice(row.index, lastIndex + 1);
    const computeUnits = run.reduce((sum, each) => sum + each.computeUnits, 0);
    return { ...row, computeUnits, lastIndex, count };
  });
}
