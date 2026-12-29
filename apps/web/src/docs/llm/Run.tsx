import { CodeBlock } from "../frame/CodeBlock.tsx";
import { Heading } from "../frame/Heading.tsx";
import { RUN_COMMANDS } from "./samples.ts";
import { RUN } from "./sections.ts";

export function Run() {
  return (
    <>
      <Heading section={RUN} />
      <CodeBlock code={RUN_COMMANDS} />
    </>
  );
}
