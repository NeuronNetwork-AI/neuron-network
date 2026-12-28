import { CodeBlock } from "../frame/CodeBlock.tsx";
import { Heading } from "../frame/Heading.tsx";
import { BLOCKHASH } from "./samples.ts";
import { RPC, VERIFY_BLOCKS, EXPLORER } from "./sections.ts";

function RpcSection() {
  return (
    <>
      <Heading section={RPC} />
      <p>
        A Solana-compatible JSON-RPC subset that unmodified <code>@solana/web3.js</code>,{" "}
        <code>@solana/spl-token</code>, Anchor clients and the Solana CLI work with (tested end to
        end):
      </p>
      <ul>
        <li>
          <strong>Chain:</strong> getHealth, getVersion, getGenesisHash, getSlot, getBlockHeight,
          getEpochInfo, getLatestBlockhash, isBlockhashValid, getMinimumBalanceForRentExemption,
          getFeeForMessage, getRecentPrioritizationFees, getTransactionCount, getBlockTime,
          getFirstAvailableBlock, minimumLedgerSlot, getIdentity
        </li>
        <li>
          <strong>Accounts:</strong> getBalance, getAccountInfo, getMultipleAccounts,
          getProgramAccounts, getTokenAccountBalance, getTokenSupply, getTokenAccountsByOwner
        </li>
        <li>
          <strong>Transactions:</strong> sendTransaction, simulateTransaction, getSignatureStatuses,
          getTransaction, requestAirdrop
        </li>
        <li>
          <strong>Blocks and history:</strong> getBlock, getBlocks, getBlocksWithLimit,
          getSignaturesForAddress
        </li>
        <li>
          <strong>WebSocket:</strong> signatureSubscribe, slotSubscribe, logsSubscribe (and
          unsubscribes)
        </li>
      </ul>
      <p>
        All commitments resolve to the sequencer&apos;s view, and an included transaction reports{" "}
        <code>finalized</code>. Block height equals slot, and <code>lastValidBlockHeight</code> is
        slot + 150. The chain never skips a slot: an empty heartbeat block is a real block with no
        transactions, and a slot past the tip returns <code>-32004</code>. The subset leaves out
        accountSubscribe, programSubscribe, versioned (v0) transactions, memo parsing and token
        balances in transaction meta.
      </p>
    </>
  );
}

function VerifyBlocksSection() {
  return (
    <>
      <Heading section={VERIFY_BLOCKS} />
      <p>
        <code>getBlock</code> adds a <code>neuron</code> field with the block&apos;s state root (a
        Merkle root over every account after the block) and transactions root (all zeros for an
        empty block), both as hex. With them, anyone can recompute the blockhash without trusting
        the node:
      </p>
      <CodeBlock code={BLOCKHASH} />
      <p>
        Standard Solana clients ignore the extra field, so web3.js <code>getBlock</code> and{" "}
        <code>getParsedBlock</code> work unchanged. A <code>full</code> block larger than 16 MiB
        returns <code>-32012</code>; ask for <code>signatures</code> and fetch the transactions one
        by one.
      </p>
    </>
  );
}

function ExplorerSection() {
  return (
    <>
      <Heading section={EXPLORER} />
      <p>
        The website includes <a href="/explorer/">Neuron Explorer</a>, a block explorer that reads
        straight from any Solana-compatible RPC: recent blocks, blocks, transactions (legacy, v0
        with lookup tables, and v1) and account history, with Neuron allowances, receipt logs,
        settlement state, instructions and events decoded from the program IDLs. Point it at Neuron
        Network running on your computer (<code>127.0.0.1:8999</code> by default) or a private RPC;
        a URL that carries an API key is kept for the browser tab only. A browser can only reach a
        node that lists the explorer&apos;s origin in <code>rpc_cors_origins</code>;{" "}
        <code>dev.toml</code> already allows the local site (<code>http://localhost:4173</code> and{" "}
        <code>http://127.0.0.1:4173</code>).
      </p>
    </>
  );
}

export function Rpc() {
  return (
    <>
      <RpcSection />
      <VerifyBlocksSection />
      <ExplorerSection />
    </>
  );
}
