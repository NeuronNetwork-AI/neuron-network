import { CORE_DRAWING } from "./drawings/core.ts";
import { Figure } from "./Figure.tsx";
import { SectionBlock } from "./SectionBlock.tsx";
import { CORE } from "./sections.ts";

export function CoreSection() {
  return (
    <SectionBlock section={CORE}>
      <p>
        The forward pass is written once, in a <code>no_std</code> Rust crate with no floating
        point. It is compiled into both builds of the program, linked into Neuron Network&apos;s
        sequencer behind the <code>sol_infer</code> calls, and linked into the host tools as the
        reference. Every copy is the same integer code, so their results can be compared exactly.
        The tests compare the whole session account with the host after every layer.
      </p>
      <Figure drawing={CORE_DRAWING}>
        Four copies of one function. The dashed pink edge is the lockstep test (the same check runs
        against the Neuron Network build); the solid green edge is the Neuron Network build handing
        each layer and the classifier to the sequencer, which runs the identical core code natively.
      </Figure>
    </SectionBlock>
  );
}
