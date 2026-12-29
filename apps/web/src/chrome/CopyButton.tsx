import { useEffect, useState } from "react";

const ANSWER_SHOWN_MS = 1_500;
const REFUSED = "Select and copy";

type CopyButtonProps = {
  readonly text: string;
};

type CopyAnswerParts = {
  readonly refused: string;
  readonly shownMs: number;
  readonly onCopied?: () => void;
};

async function isCopied(text: string): Promise<boolean> {
  if (!("clipboard" in navigator)) return false;
  return navigator.clipboard.writeText(text).then(
    () => true,
    () => false,
  );
}

export function useCopyAnswer({ refused, shownMs, onCopied }: CopyAnswerParts) {
  const [answer, setAnswer] = useState<string | null>(null);
  useEffect(() => {
    if (answer === null) return undefined;
    const timer = setTimeout(() => setAnswer(null), shownMs);
    return () => clearTimeout(timer);
  }, [answer, shownMs]);
  const copy = async (text: string) => {
    const isDone = await isCopied(text);
    if (isDone) onCopied?.();
    setAnswer(isDone ? "Copied" : refused);
  };
  return { answer, copy: (text: string) => void copy(text) };
}

export function CopyButton({ text }: CopyButtonProps) {
  const { answer, copy } = useCopyAnswer({ refused: REFUSED, shownMs: ANSWER_SHOWN_MS });
  return (
    <button type="button" className="copy" onClick={() => copy(text)}>
      {answer ?? "Copy"}
    </button>
  );
}
