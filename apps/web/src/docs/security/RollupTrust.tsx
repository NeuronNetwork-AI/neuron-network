import { Heading } from "../frame/Heading.tsx";
import { ROLLUP } from "./sections.ts";

export function RollupTrust() {
  return (
    <>
      <Heading section={ROLLUP} />
      <ul>
        <li>
          <strong>The sequencer.</strong> It orders and executes transactions. Anyone with the data
          can re-execute every block (<code>neuron-node replay</code>) and check the state roots,
          and anyone can run a node that does so as the chain grows.
        </li>
        <li>
          <strong>Checkpoints are signed by the sequencer.</strong> <code>neuron_settlement</code>{" "}
          guarantees they form one forward-only, linked, tamper-evident chain signed by the
          sequencer key. Whether each state root is correct is checked by replaying the blocks, and
          fraud proofs bring that check to Solana.
        </li>
        <li>
          <strong>Safety valves.</strong> Recent roots only verify after a challenge window; the
          admin can invalidate a bad root, pause verification, or rewind to a known-good checkpoint.
          Admin handover is two-step, and only the program&apos;s upgrade authority can create a
          rollup&apos;s settlement state.
        </li>
        <li>
          <strong>The bridge inherits this.</strong> Withdrawals are paid against settled state
          roots, so until fraud proofs arrive they rest on the sequencer&apos;s checkpoints. Its
          rails: the challenge window, per-asset deposit caps, a pause switch, and deposits read at
          finalized commitment. Neuron Network&apos;s gas lamports can never be withdrawn.
        </li>
        <li>
          <strong>Coming:</strong> fraud proofs. Until they arrive, Neuron Network state, and any
          bridged funds on it, rests on the sequencer, and anyone can replay every block to check
          it.
        </li>
      </ul>
    </>
  );
}
