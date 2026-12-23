import { useCopyAnswer } from "../../chrome/CopyButton.tsx";

const SHOWN_MS = 1500;

export function CopyValue({ text }: { readonly text: string }) {
  const { answer, copy } = useCopyAnswer({ refused: "Copy", shownMs: SHOWN_MS });
  return (
    <button type="button" className="copy" onClick={() => copy(text)}>
      {answer ?? "Copy"}
    </button>
  );
}
