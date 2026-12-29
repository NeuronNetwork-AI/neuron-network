import { speaker } from "../live/turns.ts";
import { describeContext, liveNow } from "../reading.ts";
import type { Reading, TxSummary } from "../reading.ts";
import type { SignatureEntry } from "../rpc/parseAccount.ts";
import { describe } from "../words/describe.ts";
import type { Described } from "../words/describeLane.ts";
import { foldRows } from "../words/foldRows.ts";

export type TxRow = {
  readonly key: string;
  readonly entry: SignatureEntry;
  readonly described: Described;
  readonly who: string | undefined;
  readonly more: number;
};

export function txRows(
  reading: Reading,
  entries: readonly SignatureEntry[],
  summaries: readonly (TxSummary | undefined)[],
  most: number,
): TxRow[] {
  const context = describeContext(reading);
  const said = entries.map((entry, i) => {
    const summary = summaries[i];
    const account = summary?.instruction?.accounts[0]?.key;
    const who = speaker(liveNow(reading), account)?.name;
    return { entry, described: describe(summary, context), who };
  });
  const runs = foldRows(said, ({ entry, described, who }) => [
    described,
    who,
    Boolean(entry.failure),
  ]);
  return runs.slice(0, most).map(({ row, lastIndex, count }) => ({
    ...row,
    key: said[lastIndex]?.entry.signature ?? row.entry.signature,
    more: count - 1,
  }));
}
