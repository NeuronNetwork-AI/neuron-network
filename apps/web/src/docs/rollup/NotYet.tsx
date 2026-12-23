import { Heading } from "../frame/Heading.tsx";
import { NOT_YET } from "./sections.ts";

export function NotYet() {
  return (
    <>
      <Heading section={NOT_YET} />
      <ul>
        <li>Fraud proofs against posted checkpoints</li>
        <li>Deploying the bridge to devnet</li>
        <li>
          Our LLM. It&apos;s in development, and storing and running it is what this chain is for.
          Whole layers (<code>sol_infer_layer_i8</code>) and the classifier (
          <code>sol_infer_classify_i8</code>) already run natively, the 362M-parameter{" "}
          <a href="/docs/llm.html#smollm2">SmolLM2-360M-Instruct</a> runs from weights in 40
          accounts, and Qwen3-4B, with 4 billion, writes on graphics cards connected to the test
          network.
        </li>
        <li>An owner index for account scans</li>
      </ul>
    </>
  );
}
