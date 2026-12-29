import { CellCode } from "../frame/CellCode.tsx";
import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { RECEIPTS } from "./sections.ts";

const RECEIPTS_HEAD = tableRow("Export", "Description");
const RECEIPTS_ROWS = [
  tableRow(
    <>
      <code>ModelCallReceipt</code>, <code>ToolCallReceipt</code>, <code>PaymentReceipt</code>
    </>,
    "Receipt shapes (version 1)",
  ),
  tableRow(
    <code>canonicalJson(value)</code>,
    "Deterministic JSON (sorted keys, no whitespace; RFC 8785 for plain data)",
  ),
  tableRow(
    <>
      <code>saltedHashJson(salt, value)</code>, <code>newSalt()</code>
    </>,
    "Private commitment: HMAC-SHA256 keyed by a random per-receipt salt",
  ),
  tableRow(<code>hashJson(value)</code>, "Plain sha256 of canonical JSON, for public values"),
  tableRow(<code>receiptLeaf(receipt)</code>, <code>sha256(0x00 ‖ canonicalJson(receipt))</code>),
  tableRow(
    <code>buildBatch(receipts)</code>,
    <>
      Leaves, root, time range, <code>dataHash</code> and the exact file bytes
    </>,
  ),
  tableRow(
    <>
      <code>merkleRoot</code>, <code>merkleProof</code>, <code>verifyMerkleProof</code>
    </>,
    "Tree helpers; odd nodes are promoted, as in the program",
  ),
  tableRow(
    <>
      <code>proveReceipt(batch, batchIndex, i)</code>, <code>checkReceiptProof(p)</code>
    </>,
    "Everything needed to check one receipt",
  ),
  tableRow(
    <>
      <code>publishableBatch(file)</code>, <code>batchFromFile(file)</code>
    </>,
    <>
      The bytes to publish (sha256 = <CellCode name="data_hash" />
      ), and rebuilding a batch from a file
    </>,
  ),
  tableRow(
    <>
      <code>nextChain</code>, <code>replayChain(batches, genesis)</code>,{" "}
      <code>receiptsGenesisChain(…)</code>
    </>,
    "The receipt log's hash chain, from its genesis value",
  ),
];

export function Receipts() {
  return (
    <>
      <Heading section={RECEIPTS} />
      <DocsTable head={RECEIPTS_HEAD} rows={RECEIPTS_ROWS} />
    </>
  );
}
