import { useEffect, useState } from "react";

const ANSWER_SHOWN_MS = 1_500;

type CopyButtonProps = {
  readonly text: string;
};

function copy(text: string): Promise<string> {
  if (!("clipboard" in navigator)) return Promise.resolve("Select and copy");
  return navigator.clipboard.writeText(text).then(
    () => "Copied",
    () => "Select and copy",
  );
}

export function CopyButton({ text }: CopyButtonProps) {
  const [answer, setAnswer] = useState<string | null>(null);
  useEffect(() => {
    if (answer === null) return undefined;
    const timer = setTimeout(() => setAnswer(null), ANSWER_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [answer]);
  return (
    <button type="button" className="copy" onClick={() => void copy(text).then(setAnswer)}>
      {answer ?? "Copy"}
    </button>
  );
}
