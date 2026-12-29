import { SYSTEM_DRAWING } from "./drawings/system.ts";
import { Figure } from "./Figure.tsx";
import { SectionBlock } from "./SectionBlock.tsx";
import { SYSTEM } from "./sections.ts";

export function SystemSection() {
  return (
    <SectionBlock section={SYSTEM}>
      <p>
        Clients never run the model. They upload it once, start a session, and send{" "}
        <code>Step</code> transactions; the program does the rest, and the clients read the result
        straight out of the session account. The same program also runs on Neuron Network, our chain
        built for AI (an SVM rollup), where each layer of the model runs as native code. That lets
        it run a model more than 1,000 times bigger than the one on Solana.
      </p>
      <p>
        Since December 18 the live story uses a shorter way on Neuron Network, the model lane: one
        transaction asks the model, and the whole answer is in a later block. The drawing shows the
        program&apos;s own way, one step at a time.
      </p>
      <Figure drawing={SYSTEM_DRAWING}>
        Clients only send transactions and read accounts. The program owns the model and the
        sessions. Neuron Network runs the same program with each layer and the classifier moved into
        native code, and posts its state root to Solana&apos;s devnet every 150 blocks. The story
        driver also posts the live story there, a page every hour (<code>neuron_record</code>).
      </Figure>
    </SectionBlock>
  );
}
