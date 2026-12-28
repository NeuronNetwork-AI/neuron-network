import { CellCode } from "../frame/CellCode.tsx";
import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { CONFIG } from "./sections.ts";

const CONFIG_HEAD = tableRow("Key", "Default", "Meaning");
const CONFIG_ROWS = [
  tableRow(
    <code>rpcUrl</code>,
    "required",
    <>
      Solana RPC; <CellCode name="${ENV_VAR}" /> is expanded
    </>,
  ),
  tableRow(
    <code>rpcHeaders</code>,
    "none",
    <>
      Extra headers for header-auth providers; values expand <CellCode name="${ENV_VAR}" />
    </>,
  ),
  tableRow(
    <code>feePayerKeypair</code>,
    "required",
    "Relayer that pays fees, and rent for a payee's first token account",
  ),
  tableRow(
    <code>agents</code>,
    "required",
    <>
      For each agent id, its <code>owner</code> and <code>sessionKeypair</code>. Unlisted agents are
      ignored.
    </>,
  ),
  tableRow(
    <code>tools</code>,
    "none",
    <>
      For each tool name, its <code>price</code> (decimal string, &gt; 0) and <code>payTo</code>.
      Unlisted tools are free.
    </>,
  ),
  tableRow(
    <code>receiptsDir</code>,
    <code>~/.neuron/receipts</code>,
    "Where batch files and the payment journal live",
  ),
  tableRow(
    <code>batch.maxReceipts</code>,
    "32",
    "Post when this many receipts are queued (1–1024)",
  ),
  tableRow(
    <code>batch.maxDelayMs</code>,
    "10000",
    "Post at most this long after the first queued receipt",
  ),
  tableRow(
    <code>allowanceCacheMs</code>,
    "3000",
    "How long an allowance read (pause flag, budget) is reused",
  ),
  tableRow(
    <code>allowanceFetchTimeoutMs</code>,
    "2000",
    "Give up on a read and use the last known state",
  ),
  tableRow(
    <code>maxStalenessMs</code>,
    "300000",
    "After this long without a successful read, every tool is blocked",
  ),
  tableRow(
    <code>confirmTimeoutMs</code>,
    "30000",
    "How long a tool call waits for its payment to confirm",
  ),
  tableRow(<code>currencySymbol</code>, <code>$</code>, "Shown in messages"),
  tableRow(<code>programs</code>, "bundled IDLs", "Override the allowance or receipts program id"),
  tableRow(
    <code>paymentRail</code>,
    <code>&quot;allowance&quot;</code>,
    <>
      How priced tools are paid. Today&apos;s rail is a public USDC transfer from the allowance
      vault; a private one is on the roadmap (<a href="/docs/security.html#private-payments">why</a>
      )
    </>,
  ),
];

export function Configuration() {
  return (
    <>
      <Heading section={CONFIG} />
      <DocsTable head={CONFIG_HEAD} rows={CONFIG_ROWS} />
    </>
  );
}
