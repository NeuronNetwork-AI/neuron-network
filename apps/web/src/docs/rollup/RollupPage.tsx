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
        Neuron Network is our chain built for AI. We&apos;re developing it to store and run our LLM,
        which is still in development. Every 150 blocks, a minute or two, it posts a checkpoint to
        Solana&apos;s test network. Technically, it&apos;s a single-sequencer SVM rollup built on
        Anza&apos;s <code>solana-svm</code>, the same execution engine as Solana mainnet. Solana
        programs run on it unchanged, and it adds <code>sol_infer</code> syscalls for deterministic
        inference. The checkpoints go through <code>neuron_settlement</code>.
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
