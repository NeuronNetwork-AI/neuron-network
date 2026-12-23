import { Heading } from "../frame/Heading.tsx";
import { ROLLUP } from "./sections.ts";

export function RollupTrust() {
  return (
    <>
      <Heading section={ROLLUP} />
      <ul>
        <li>
          <strong>A single, trusted sequencer.</strong> It orders and executes transactions. Anyone
          with the data can re-execute every block (<code>neuron-node replay</code>) and check the
          state roots.
        </li>
        <li>
          <strong>Checkpoints are claims.</strong> <code>neuron_settlement</code> guarantees they
          form one forward-only, linked, tamper-evident chain signed by the sequencer key, not that
          each state root is correct.
        </li>
        <li>
          <strong>Safety valves.</strong> Recent roots only verify after a challenge window; the
          admin can invalidate a bad root, pause verification, or rewind to a known-good checkpoint.
          Admin handover is two-step, and only the program&apos;s upgrade authority can create a
          rollup&apos;s settlement state.
        </li>
        <li>
          <strong>The bridge inherits this.</strong> Withdrawals are paid against settled state
          roots, so they are only as safe as the sequencer until fraud proofs exist. Its rails: the
          challenge window, per-asset deposit caps, a pause switch, and deposits read at finalized
          commitment. Neuron Network&apos;s gas lamports can never be withdrawn.
        </li>
        <li>
          <strong>Not yet:</strong> fraud or validity proofs. Until then, treat Neuron Network state
          (and bridged funds on it) as trusted-sequencer state.
        </li>
      </ul>
    </>
  );
}
