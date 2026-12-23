import { CopyButton } from "../../chrome/CopyButton.tsx";
import { Scroller } from "../../page/Scroller.tsx";

type CodeBlockProps = {
  readonly code: string;
};

export function CodeBlock({ code }: CodeBlockProps) {
  return (
    <>
      <CopyButton text={code} />
      <Scroller tag="pre">
        <code>{code}</code>
      </Scroller>
    </>
  );
}
