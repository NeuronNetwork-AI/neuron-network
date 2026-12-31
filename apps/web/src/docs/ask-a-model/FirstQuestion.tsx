import { CodeBlock } from "../frame/CodeBlock.tsx";
import { Heading } from "../frame/Heading.tsx";
import { FIRST_QUESTION_SCRIPT } from "./samples.ts";
import { FIRST } from "./sections.ts";

export function FirstQuestion() {
  return (
    <>
      <Heading section={FIRST} />
      <p>
        Save this as <code>ask.cjs</code> and run it with <code>NEURON_RPC</code> set to your node
        and <code>NEURON_TOKENIZER</code> to the tokenizer file. It is the file{" "}
        <code>packages/lane-client/examples/first-question.cjs</code>, and a test runs it against a
        local chain.
      </p>
      <CodeBlock code={FIRST_QUESTION_SCRIPT} />
    </>
  );
}
