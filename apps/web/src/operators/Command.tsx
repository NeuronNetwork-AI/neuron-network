import { CopyButton } from "../chrome/CopyButton.tsx";
import { Scroller } from "../page/Scroller.tsx";

export function Command({ text }: { readonly text: string }) {
  return (
    <div className="cmd">
      <CopyButton text={text} />
      <Scroller tag="pre">
        <code>{text}</code>
      </Scroller>
    </div>
  );
}
