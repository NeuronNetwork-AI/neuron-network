import { DocsFrame } from "../frame/DocsFrame.tsx";
import { BuildAndTest } from "./BuildAndTest.tsx";
import { PreviewSite } from "./PreviewSite.tsx";
import { Prerequisites } from "./Prerequisites.tsx";
import { RunNode } from "./RunNode.tsx";
import { QUICKSTART_SECTIONS } from "./sections.ts";

export function QuickstartPage() {
  return (
    <DocsFrame path="/docs/quickstart.html" sections={QUICKSTART_SECTIONS} hasCodeBlocks>
      <p className="eyebrow">Get started</p>
      <h1>Quickstart</h1>
      <p className="lead">
        Build the programs, run the test suites, and run your own copy of Neuron Network on your
        computer. Ordinary Solana tools can talk to it. The code is on{" "}
        <a href="https://github.com/NeuronNetwork-AI/neuron-network">GitHub</a>, and every command
        below runs from the repository root.
      </p>
      <Prerequisites />
      <BuildAndTest />
      <RunNode />
      <PreviewSite />
    </DocsFrame>
  );
}
