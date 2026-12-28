import { CodeBlock } from "../frame/CodeBlock.tsx";
import { Heading } from "../frame/Heading.tsx";
import { INSTALL_PACKAGE, AIRDROP } from "./samples.ts";
import { INSTALL, FUNDS } from "./sections.ts";

function InstallSection() {
  return (
    <>
      <Heading section={INSTALL} />
      <p>From a clone of the repository, in your app&apos;s folder (Node.js 22.18 or newer):</p>
      <CodeBlock code={INSTALL_PACKAGE} />
      <p>
        Inside the repository itself, <code>npm install ./packages/lane-client</code> does the same.
        You need a chain with the model lane, such as one you start yourself (
        <a href="/docs/quickstart.html#node">Run Neuron Network on your computer</a>, with the lane
        on, see <a href="/docs/rollup.html">Neuron Network</a>), and the tokenizer file of the model
        you ask: <code>npm run model:fetch</code> downloads{" "}
        <code>packages/model/weights/tok512.bin</code> for stories260K.
      </p>
    </>
  );
}

function FundsSection() {
  return (
    <>
      <Heading section={FUNDS} />
      <p>
        Each question is paid by your app&apos;s wallet. On a test chain the wallet gets play money
        from the node&apos;s faucet:
      </p>
      <CodeBlock code={AIRDROP} />
      <p>
        The example below does the same with <code>requestAirdrop</code> from your code.
      </p>
    </>
  );
}

export function Setup() {
  return (
    <>
      <InstallSection />
      <FundsSection />
    </>
  );
}
