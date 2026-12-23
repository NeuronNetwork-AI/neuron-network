import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { MONEY } from "./sections.ts";

const MONEY_HEAD = tableRow("Export", "Description");
const MONEY_ROWS = [
  tableRow(
    <code>remainingAllowance(a, nowSec)</code>,
    "What the assistant can still spend now. Mirrors the program's period roll; the program stays authoritative.",
  ),
  tableRow(<code>periodLabel(seconds)</code>, '"this week\'s", "today\'s", … for messages'),
  tableRow(
    <code>toBaseUnits(&quot;0.02&quot;, 6)</code>,
    "Exact decimal string to base units (bigint); rejects extra precision",
  ),
  tableRow(
    <code>formatAmount(20000n, 6)</code>,
    <>
      <code>&quot;$0.02&quot;</code>, with no floating point
    </>,
  ),
];

export function Money() {
  return (
    <>
      <Heading section={MONEY} />
      <DocsTable head={MONEY_HEAD} rows={MONEY_ROWS} />
    </>
  );
}
