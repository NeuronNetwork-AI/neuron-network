import { CellCode } from "../frame/CellCode.tsx";
import { CodeBlock } from "../frame/CodeBlock.tsx";
import { DocsTable } from "../frame/DocsTable.tsx";
import { Heading } from "../frame/Heading.tsx";
import { tableRow } from "../frame/tableRow.ts";
import { NODE_COMMANDS } from "./samples.ts";
import { NODE, CONFIG } from "./sections.ts";

const CONFIG_HEAD = tableRow("Key", "Default", "Meaning");
const CONFIG_ROWS = [
  tableRow(<CellCode name="data_dir" />, "required", "Genesis, program copies and the block log"),
  tableRow(
    <CellCode name="rpc_addr" />,
    <code>127.0.0.1:8999</code>,
    "JSON-RPC; the WebSocket is on port + 1 (where web3.js looks)",
  ),
  tableRow(
    <CellCode name="block_time_ms" />,
    "400",
    "Least time from one block's start to the next while transactions wait (a block that runs longer is followed 10 ms after it ends)",
  ),
  tableRow(
    <CellCode name="empty_block_ms" />,
    "2000",
    "Empty-block heartbeat (keep it under ~10 s for web3.js)",
  ),
  tableRow(
    <CellCode name="rpc_auth_token" />,
    "none",
    <>
      Require <code>Authorization: Bearer …</code> (or <code>?token=</code> for WebSockets)
    </>,
  ),
  tableRow(
    <CellCode name="rpc_cors_origins" />,
    "none",
    "Browser origins allowed to call the RPC (no CORS by default)",
  ),
  tableRow(
    <CellCode name="airdrop_max_lamports" />,
    "10 SOL",
    <>
      Per-request faucet cap; 0 disables <code>requestAirdrop</code>
    </>,
  ),
  tableRow(
    <CellCode name="tx_history_slots" />,
    "unbounded",
    "Keep landed transactions for this many slots",
  ),
  tableRow(
    <code>[genesis]</code>,
    "",
    <>
      <CellCode name="genesis_time" />, <CellCode name="faucet_keypair" />, <code>accounts</code>{" "}
      (pubkey or keypair, lamports), <code>programs</code> (program_id, path)
    </>,
  ),
  tableRow(
    <code>[settlement]</code>,
    "off",
    <>
      <CellCode name="solana_rpc_url" />, <CellCode name="chain_id" />,{" "}
      <CellCode name="sequencer_keypair" />, <CellCode name="every_blocks" />, <code>headers</code>
    </>,
  ),
];

function NodeSection() {
  return (
    <>
      <Heading section={NODE} />
      <CodeBlock code={NODE_COMMANDS} />
      <p>
        Run flags: <code>--data-dir</code>, <code>--rpc-addr</code>, <code>--block-time-ms</code>,{" "}
        <code>--empty-block-ms</code>, <code>--no-settlement</code>, <code>--no-airdrop</code>.
      </p>
    </>
  );
}

function ConfigSection() {
  return (
    <>
      <Heading section={CONFIG} />
      <p>
        TOML or JSON. Relative paths resolve against the config file, and{" "}
        <code>{"${ENV_VAR}"}</code> is expanded in URLs, tokens, headers and keypair paths.
      </p>
      <DocsTable head={CONFIG_HEAD} rows={CONFIG_ROWS} />
    </>
  );
}

export function RunNode() {
  return (
    <>
      <NodeSection />
      <ConfigSection />
    </>
  );
}
