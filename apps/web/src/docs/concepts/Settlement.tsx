import { Heading } from "../frame/Heading.tsx";
import { SETTLEMENT } from "./sections.ts";

export function Settlement() {
  return (
    <>
      <Heading section={SETTLEMENT} />
      <p>
        Neuron Network, our SVM rollup, runs agent actions fast and cheaply, and adds{" "}
        <code>sol_infer</code> for on-chain inference. Its sequencer posts{" "}
        <strong>checkpoints</strong> (slot, blockhash, state root) to <code>neuron_settlement</code>{" "}
        on Solana:
      </p>
      <ul>
        <li>
          Each checkpoint must move forward and name the previous checkpoint&apos;s blockhash, so
          the posted history is one unbroken line, folded into a hash chain.
        </li>
        <li>
          Recent state roots become verifiable after a <strong>challenge window</strong>. During it,
          the admin can invalidate a bad root, or pause and <strong>rewind</strong> to a known-good
          checkpoint; the rewind is recorded in the chain too.
        </li>
        <li>
          The <a href="/docs/rollup.html#bridge">bridge</a> pays Neuron Network withdrawals on
          Solana against these settled roots. A checkpoint is signed by the sequencer, and anyone
          can check it by replaying the blocks. Fraud proofs, which let anyone prove a wrong one on
          Solana, are the next step. See{" "}
          <a href="/docs/security.html">Security &amp; trust model</a>.
        </li>
      </ul>
    </>
  );
}
