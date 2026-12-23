import { DocsFrame } from "../frame/DocsFrame.tsx";
import { Setup } from "./Setup.tsx";
import { FirstQuestion } from "./FirstQuestion.tsx";
import { PackageCalls } from "./PackageCalls.tsx";
import { Errors } from "./Errors.tsx";
import { ASK_A_MODEL_SECTIONS } from "./sections.ts";

export function AskAModelPage() {
  return (
    <DocsFrame path="/docs/ask-a-model.html" sections={ASK_A_MODEL_SECTIONS} hasCodeBlocks>
      <p className="eyebrow">Build</p>
      <h1>Ask a model from your app</h1>
      <p className="lead">
        Your app sends a model on the test chain a question from its own wallet, reads the words as
        the node writes them, and gets the whole answer with the conversation&apos;s address and the
        block that recorded it. Nothing run by Neuron sits between your app and the chain.
      </p>
      <div className="callout">
        <p>
          <strong>Test network only.</strong> Nothing here goes to mainnet. The package is in this
          repository and is not published to a package registry.
        </p>
      </div>
      <Setup />
      <FirstQuestion />
      <PackageCalls />
      <Errors />
    </DocsFrame>
  );
}
