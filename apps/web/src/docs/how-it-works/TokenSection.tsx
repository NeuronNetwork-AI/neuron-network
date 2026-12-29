import { TOKEN_DRAWING } from "./drawings/token.ts";
import { Figure } from "./Figure.tsx";
import { SectionBlock } from "./SectionBlock.tsx";
import { TOKEN } from "./sections.ts";

export function TokenSection() {
  return (
    <SectionBlock section={TOKEN}>
      <p>
        A <code>Step</code> transaction doesn&apos;t name a position. It loads the session, runs the
        next <em>unit</em> (one layer, or the final classifier) as many times as its compute budget
        allows, and saves the session again. Any Step continues from wherever the last one stopped,
        so a client can fire dozens at once and the chain runs them back to back.
      </p>
      <Figure drawing={TOKEN_DRAWING}>
        Everything a token needs between transactions lives in the session account: position, which
        layer is next, the residual vector, and the int8 key/value cache. That is what lets one
        token span transactions, and many Step transactions share a block. The figure shows the
        model on Solana, with five layers and a vocabulary of 512 tokens. The live story&apos;s
        SmolLM2-360M-Instruct runs the same loop with 32 layers and 49,152.
      </Figure>
    </SectionBlock>
  );
}
