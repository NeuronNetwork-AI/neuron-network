import { CodeBlock } from "../frame/CodeBlock.tsx";
import { Heading } from "../frame/Heading.tsx";
import { VERIFY_PAYMENT } from "./samples.ts";
import { EXAMPLE } from "./sections.ts";

export function Example() {
  return (
    <>
      <Heading section={EXAMPLE} />
      <p>
        To show the &quot;verified&quot; checkmark for a paid tool call, read the payment&apos;s{" "}
        <code>Spent</code> event, find its receipt in the published batch, and check the proof on
        chain.
      </p>
      <CodeBlock code={VERIFY_PAYMENT} />
    </>
  );
}
