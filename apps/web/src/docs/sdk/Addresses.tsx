import { CellCode } from "../frame/CellCode.tsx";
import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { ACCOUNTS } from "./sections.ts";

const ACCOUNTS_HEAD = tableRow("Export", "Description");
const ACCOUNTS_ROWS = [
  tableRow(
    <>
      <CellCode name="ALLOWANCE_PROGRAM_ID" />, <CellCode name="RECEIPTS_PROGRAM_ID" />,{" "}
      <CellCode name="SETTLEMENT_PROGRAM_ID" />
    </>,
    "Program ids from the bundled IDLs",
  ),
  tableRow(
    <>
      <code>allowanceProgram(provider, id?)</code>, <code>receiptsProgram(…)</code>,{" "}
      <code>settlementProgram(…)</code>
    </>,
    "Typed Anchor clients",
  ),
  tableRow(
    <code>agentIdFor(runtimeAgentId)</code>,
    <>
      The 32-byte <CellCode name="agent_id" />: <code>sha256(&quot;neuron:&quot; + id)</code>
    </>,
  ),
  tableRow(
    <code>allowancePda(owner, agentId)</code>,
    <CellCode name={'["allowance", owner, agent_id]'} />,
  ),
  tableRow(
    <>
      <code>payeePda(allowance, payee)</code>, <code>requestPda(allowance, id)</code>
    </>,
    "Allowlist entry and spend request addresses",
  ),
  tableRow(<code>vaultAddress(mint, allowance)</code>, "The allowance's vault (its ATA)"),
  tableRow(
    <code>receiptLogPda(owner, agentId)</code>,
    <CellCode name={'["receipts", owner, agent_id]'} />,
  ),
  tableRow(<code>rollupStatePda(chainId)</code>, <CellCode name={'["rollup", chain_id u64 LE]'} />),
];

export function Addresses() {
  return (
    <>
      <Heading section={ACCOUNTS} />
      <DocsTable head={ACCOUNTS_HEAD} rows={ACCOUNTS_ROWS} />
    </>
  );
}
