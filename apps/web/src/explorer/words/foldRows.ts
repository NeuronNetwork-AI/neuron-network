export type Run<Row> = {
  readonly row: Row;
  readonly firstIndex: number;
  readonly lastIndex: number;
  readonly count: number;
};

export function foldRows<Row>(rows: readonly Row[], saysOf: (row: Row) => unknown): Run<Row>[] {
  const runs: (Run<Row> & { readonly key: string })[] = [];
  rows.forEach((row, i) => {
    const key = JSON.stringify(saysOf(row));
    const previous = runs.at(-1);
    if (previous?.key !== key) {
      runs.push({ row, key, firstIndex: i, lastIndex: i, count: 1 });
      return;
    }
    runs[runs.length - 1] = { ...previous, lastIndex: i, count: previous.count + 1 };
  });
  return runs.map(({ row, firstIndex, lastIndex, count }) => ({
    row,
    firstIndex,
    lastIndex,
    count,
  }));
}
