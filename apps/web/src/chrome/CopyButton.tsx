import { useEffect, useState } from "react";

const ANSWER_SHOWN_MS = 1_500;
const REFUSED = "Select and copy";

type CopyButtonProps = {
  readonly text: string;
};

type CopyAnswerParts = {
  readonly refused: string;
  readonly shownMs: number;
};

function copyToClipboard(text: string, refused: string): Promise<string> {
  if (!("clipboard" in navigator)) return Promise.resolve(refused);
  return navigator.clipboard.writeText(text).then(
    () => "Copied",
    () => refused,
  );
}

export function useCopyAnswer({ refused, shownMs }: CopyAnswerParts) {
  const [answer, setAnswer] = useState<string | null>(null);
  useEffect(() => {
    if (answer === null) return undefined;
    const timer = setTimeout(() => setAnswer(null), shownMs);
    return () => clearTimeout(timer);
  }, [answer, shownMs]);
  return { answer, copy: (text: string) => void copyToClipboard(text, refused).then(setAnswer) };
}

export function CopyButton({ text }: CopyButtonProps) {
  const { answer, copy } = useCopyAnswer({ refused: REFUSED, shownMs: ANSWER_SHOWN_MS });
  return (
    <button type="button" className="copy" onClick={() => copy(text)}>
      {answer ?? "Copy"}
    </button>
  );
}
