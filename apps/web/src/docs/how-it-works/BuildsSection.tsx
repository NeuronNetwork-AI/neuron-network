import { BUILDS_DRAWING } from "./drawings/builds.ts";
import { Figure } from "./Figure.tsx";
import { SectionBlock } from "./SectionBlock.tsx";
import { BUILDS } from "./sections.ts";

export function BuildsSection() {
  return (
    <SectionBlock section={BUILDS}>
      <p>
        Both builds run the same program and produce the same tokens. The difference is where the
        heavy work runs. On Solana, every layer and the classifier execute as metered bytecode
        inside the VM. On Neuron Network, the program hands each layer and the classifier to native
        code through <code>sol_infer</code> calls, and keeps only the session&apos;s bookkeeping in
        the VM.
      </p>
      <Figure drawing={BUILDS_DRAWING}>
        Only the green hops differ. Solana is capped by its 12M compute units per writable account
        per block, which is why one story gets about four tokens per block there; separate stories
        run in parallel. Both figures are for the model on Solana, measured on 2026-11-21, a day
        before whole layers moved to native code.
      </Figure>
    </SectionBlock>
  );
}
