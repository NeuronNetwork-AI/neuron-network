import { DocsFrame } from "../frame/DocsFrame.tsx";
import { Measured } from "./Measured.tsx";
import { Speed } from "./Speed.tsx";
import { Mainnet } from "./Mainnet.tsx";
import { OtherClusters } from "./OtherClusters.tsx";
import { LiveStory } from "./LiveStory.tsx";
import { Models } from "./Models.tsx";
import { Stories15M } from "./Stories15M.tsx";
import { SmolLm2 } from "./SmolLm2.tsx";
import { Scorecard } from "./Scorecard.tsx";
import { IntegerMath } from "./IntegerMath.tsx";
import { Program } from "./Program.tsx";
import { Instructions } from "./Instructions.tsx";
import { Run } from "./Run.tsx";
import { Costs } from "./Costs.tsx";
import { LLM_SECTIONS } from "./sections.ts";

export function LlmPage() {
  return (
    <DocsFrame path="/docs/llm.html" sections={LLM_SECTIONS} hasCodeBlocks>
      <p className="eyebrow">The model</p>
      <h1>The language model</h1>
      <p className="lead">
        A language model runs on Solana. Its weights live in a Solana account and every token it
        writes is computed by a Solana program (<code>neuron_llm</code>). The math is integer-only,
        so every validator that runs it gets the same answer, bit for bit.
      </p>
      <p>
        It&apos;s small, about 260,000 parameters, and it writes short children&apos;s stories. Our
        LLM is still in development. A model that size needs far more math than a Solana transaction
        allows, so we&apos;re developing <a href="/docs/rollup.html">Neuron Network</a>, our own
        chain, to store and run it. A <a href="#models">bigger model</a> on this page, with 362
        million parameters, already runs there.
      </p>
      <div className="callout callout--ok">
        <p>
          <strong>On Solana mainnet.</strong> Since 2026-12-15 the model is locked in a mainnet
          account and the program has written its first story there, identical to the off-chain run
          and to the first story on devnet (<a href="#mainnet">details</a>).
        </p>
      </div>
      <Measured />
      <Speed />
      <Mainnet />
      <OtherClusters />
      <LiveStory />
      <Models />
      <Stories15M />
      <SmolLm2 />
      <Scorecard />
      <IntegerMath />
      <Program />
      <Instructions />
      <Run />
      <Costs />
    </DocsFrame>
  );
}
