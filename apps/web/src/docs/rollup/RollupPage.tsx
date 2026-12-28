import { DocsFrame } from "../frame/DocsFrame.tsx";
import { SolInfer } from "./SolInfer.tsx";
import { RunNode } from "./RunNode.tsx";
import { Rpc } from "./Rpc.tsx";
import { Limits } from "./Limits.tsx";
import { Settlement } from "./Settlement.tsx";
import { NotYet } from "./NotYet.tsx";
import { ROLLUP_SECTIONS } from "./sections.ts";

export function RollupPage() {
  return (
    <DocsFrame path="/docs/rollup.html" sections={ROLLUP_SECTIONS} hasCodeBlocks>
      <p className="eyebrow">The rollup</p>
      <h1>Neuron Network</h1>
      <p className="lead">
        Neuron Network is the chain built for verifiable AI on Solana. It stores and runs models too
        big for Solana itself, and every 150 blocks, a minute or two, it posts a checkpoint of its
        state to Solana&apos;s test network. Technically, it&apos;s an SVM rollup built on{" "}
        <code>solana-svm</code>, the same execution engine as Solana mainnet. The sequencer makes
        about two blocks a second, and anyone can check every block. Solana programs run on it
        unchanged, and it adds <code>sol_infer</code> syscalls for deterministic inference. The
        checkpoints go through <code>neuron_settlement</code>.
      </p>
      <SolInfer />
      <RunNode />
      <Rpc />
      <Limits />
      <Settlement />
      <NotYet />
    </DocsFrame>
  );
}
