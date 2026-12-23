import { CodeBlock } from "../frame/CodeBlock.tsx";
import { Heading } from "../frame/Heading.tsx";
import { CONNECT, RUN_NODE, SOLANA_TOOLS } from "./commands.ts";
import { NODE } from "./sections.ts";

function WhatItStarts() {
  return (
    <>
      <p>
        This gives you a private copy of Neuron Network for development. Only your computer can
        reach it, it starts with no history, and its SOL is play money from a built-in faucet.
        It&apos;s the same software we run Neuron Network on; it just isn&apos;t connected to anyone
        else&apos;s.
      </p>
      <p>
        This starts <code>neuron-node</code> with <code>apps/chain/node/dev.toml</code>: JSON-RPC on{" "}
        <code>http://127.0.0.1:8999</code>, the WebSocket on port 9000, and blocks every 400 ms when
        there&apos;s work. The faucet and genesis funds come from your Solana CLI wallet. The dev
        config ships with SPL Token and the ATA program at genesis; uncomment{" "}
        <code>neuron_allowance</code> in it after <code>anchor build</code>.
      </p>
    </>
  );
}

export function RunNode() {
  return (
    <>
      <Heading section={NODE} />
      <CodeBlock code={RUN_NODE} />
      <WhatItStarts />
      <p>Solana tools work against it unchanged:</p>
      <CodeBlock code={SOLANA_TOOLS} />
      <CodeBlock code={CONNECT} />
      <p>
        To check a chain&apos;s history at any time, re-execute it from genesis:{" "}
        <code>neuron-node replay --data-dir apps/chain/target/dev-chain</code>. See{" "}
        <a href="/docs/rollup.html">Neuron Network</a> for configuration, settlement and limits.
      </p>
    </>
  );
}
