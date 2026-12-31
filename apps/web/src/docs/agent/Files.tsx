import { CellCode } from "../frame/CellCode.tsx";
import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { FILES } from "./sections.ts";

const FILES_HEAD = tableRow(
  <>
    Path under <code>receiptsDir/&lt;agent&gt;/</code>
  </>,
  "What",
);
const FILES_ROWS = [
  tableRow(
    <code>NNNNNNNN.receipts.json</code>,
    <>
      The publishable batch: canonical receipts; sha256 equals the on-chain{" "}
      <CellCode name="data_hash" />
    </>,
  ),
  tableRow(
    <code>NNNNNNNN.json</code>,
    "Private record with the salts, signatures and payment links. Never publish it.",
  ),
  tableRow(
    <code>payments/&lt;signature&gt;.json</code>,
    "Payments not yet confirmed (the journal)",
  ),
  tableRow(
    <code>pending-*.json</code>,
    "Receipts that couldn't be posted (shutdown, overflow), kept rather than dropped",
  ),
];

export function Files() {
  return (
    <>
      <Heading section={FILES} />
      <DocsTable head={FILES_HEAD} rows={FILES_ROWS} />
    </>
  );
}
