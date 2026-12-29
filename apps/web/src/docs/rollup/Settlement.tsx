import { Heading } from "../frame/Heading.tsx";
import { SETTLEMENT_POSTER, BRIDGE } from "./sections.ts";

function SettlementPosterSection() {
  return (
    <>
      <Heading section={SETTLEMENT_POSTER} />
      <p>
        With a <code>[settlement]</code> section, the node posts a checkpoint every{" "}
        <code>every_blocks</code> blocks to <code>neuron_settlement</code> on Solana. It runs off
        the block path, so a slow or unreachable Solana never stalls Neuron Network. It resyncs from
        the on-chain state after restarts or rejections, backs off between retries, and scrubs RPC
        credentials from its logs. Set it up once with <code>neuron-node init-settlement</code>,
        signed by the program&apos;s upgrade authority. Use separate keys for the faucet, genesis
        funds and the sequencer.
      </p>
    </>
  );
}

function BridgeSection() {
  return (
    <>
      <Heading section={BRIDGE} />
      <p>
        <code>neuron_bridge</code> moves SPL tokens (USDC, and SOL as wrapped SOL) between Solana
        and Neuron Network. It is one program, deployed on both chains.
      </p>
      <ul>
        <li>
          <strong>Deposit:</strong> lock tokens in the bridge&apos;s vault on Solana. The
          node&apos;s relayer reads deposits once they&apos;re finalized and mints the same amount
          of a wrapped token on Neuron Network, in order. Both chains keep the same hash chain over
          every deposit.
        </li>
        <li>
          <strong>Withdraw:</strong> burn the wrapped tokens on Neuron Network, which writes a
          permanent withdrawal record. Once a checkpoint containing it is past the challenge window,
          anyone can pay it out on Solana. The payout needs a Merkle proof of the record against
          that checkpoint&apos;s state root (from the node&apos;s <code>getAccountProof</code>),
          checked by the bridge program and <code>neuron_settlement</code>. Each withdrawal pays out
          once, to its recipient.
        </li>
        <li>
          <strong>Safeguards:</strong> per-asset deposit caps, a pause switch, and the challenge
          window. Neuron Network&apos;s native lamports can&apos;t be withdrawn. Until fraud proofs
          arrive, withdrawals rest on the sequencer&apos;s checkpoints. The bridge runs on a local
          setup (solana-test-validator plus a node), and devnet comes next.
        </li>
      </ul>
    </>
  );
}

export function Settlement() {
  return (
    <>
      <SettlementPosterSection />
      <BridgeSection />
    </>
  );
}
