import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { LIMITS, REPLAY } from "./sections.ts";

const LIMITS_HEAD = tableRow("Limit", "Value");
const LIMITS_ROWS = [
  tableRow("Transaction size", "64 KiB (base58 only up to 1,683 characters; use base64)"),
  tableRow("Static account keys", "38, all unique; sysvars and builtins are read-only"),
  tableRow("Signatures", "Must equal the header's required count"),
  tableRow("Compute per block", "48M requested CU; the rest waits for the next block"),
  tableRow("Program deploys", "Genesis only; top-level loader-v3 instructions are refused"),
  tableRow("Mempool", "50,000 transactions / 64 MiB"),
  tableRow(
    "RPC",
    "Batches of 100; 16 MiB scan responses; WebSocket 1,024 connections × 100 subscriptions",
  ),
];

function LimitsSection() {
  return (
    <>
      <Heading section={LIMITS} />
      <DocsTable head={LIMITS_HEAD} rows={LIMITS_ROWS} />
      <p>
        Every transaction is checked on submission (size, shape, signatures, blockhash, duplicates)
        even with <code>skipPreflight</code>. Health turns unhealthy if no block is produced for 3 ×{" "}
        <code>empty_block_ms</code>, and a crash in block production stops the process rather than
        leaving it running broken.
      </p>
    </>
  );
}

function ReplaySection() {
  return (
    <>
      <Heading section={REPLAY} />
      <ul>
        <li>
          Genesis (with program binaries pinned by sha256) and every block are written to{" "}
          <code>data_dir</code> and fsynced before anyone can see the block.
        </li>
        <li>
          On restart the node re-executes the whole log and refuses to start on any mismatch;{" "}
          <code>neuron-node replay</code> does the same as a check. A half-written last line from a
          crash is dropped.
        </li>
        <li>
          With a <code>[storage]</code> section the node also saves a snapshot every{" "}
          <code>snapshot_every_slots</code> blocks and when it stops: the accounts that changed
          since genesis and the chain&apos;s state. A restart restores the newest snapshot, checks
          that its accounts hash to the saved state root, and re-executes only the blocks recorded
          after it. At each snapshot the block log rolls over into a gzipped archive, and the oldest
          archives go past <code>archive_max_bytes</code>, never one the oldest kept snapshot
          doesn&apos;t cover. Once blocks are pruned, <code>neuron-node replay</code> starts from
          the oldest snapshot.
        </li>
        <li>
          Each blockhash commits to its parent, slot, timestamp, the state root (a Merkle root over
          every account) and a root over the block&apos;s transactions.
        </li>
        <li>
          Block timestamps come from the sequencer&apos;s clock and never go backwards. Run NTP on
          the sequencer.
        </li>
      </ul>
    </>
  );
}

export function Limits() {
  return (
    <>
      <LimitsSection />
      <ReplaySection />
    </>
  );
}
