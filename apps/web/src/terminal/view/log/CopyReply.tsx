import { useCopyAnswer } from "../../../chrome/CopyButton.tsx";
import { Icon } from "../Icon.tsx";

const COPY_ANSWER = { refused: "Copy the reply", shownMs: 1_500 };

export function CopyReply({ text }: { readonly text: string }) {
  const { answer, copy } = useCopyAnswer(COPY_ANSWER);
  const isCopied = answer === "Copied";
  return (
    <button
      className={isCopied ? "icon-btn m__act is-done" : "icon-btn m__act"}
      type="button"
      aria-label={isCopied ? "Copied" : "Copy the reply"}
      title="Copy the reply"
      onClick={() => copy(text)}
    >
      <Icon name={isCopied ? "check" : "copy"} />
    </button>
  );
}
