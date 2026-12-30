import { CodeBlock } from "../frame/CodeBlock.tsx";
import { Heading } from "../frame/Heading.tsx";
import { PREVIEW_SITE } from "./commands.ts";
import { SITE } from "./sections.ts";

export function PreviewSite() {
  return (
    <>
      <Heading section={SITE} />
      <CodeBlock code={PREVIEW_SITE} />
      <p>
        After changing a program, regenerate the{" "}
        <a href="/docs/programs.html">programs reference</a> with{" "}
        <code>npm run sync-idl &amp;&amp; npm run docs:reference</code>.
      </p>
    </>
  );
}
