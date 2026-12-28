import { Heading } from "../frame/Heading.tsx";
import { NOT_YET } from "./sections.ts";

export function NotYet() {
  return (
    <>
      <Heading section={NOT_YET} />
      <ul>
        <li>Fraud proofs against posted checkpoints</li>
        <li>The bridge on devnet</li>
        <li>
          Our LLM, a large language model of our own, stored and run on this chain. Whole layers (
          <code>sol_infer_layer_i8</code>) and the classifier (<code>sol_infer_classify_i8</code>)
          run natively today, the 362M-parameter{" "}
          <a href="/docs/llm.html#smollm2">SmolLM2-360M-Instruct</a> runs from weights in 40
          accounts, and Qwen3-4B, with 4 billion, writes on graphics cards connected to the test
          network.
        </li>
        <li>An owner index for account scans</li>
      </ul>
    </>
  );
}
