import { useEffect, useState } from "react";

const SHOWN_MS = 1_500;

export type Copying = {
  readonly isCopied: boolean;
  readonly copy: (text: string) => void;
};

export function useCopied(onCopied: () => void = () => undefined): Copying {
  const [copies, setCopies] = useState(0);
  useEffect(() => {
    if (copies === 0) return undefined;
    const timer = setTimeout(() => setCopies(0), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [copies]);
  const copy = (text: string) => {
    if (!("clipboard" in navigator)) return;
    void navigator.clipboard.writeText(text).then(
      () => {
        onCopied();
        setCopies((count) => count + 1);
      },
      () => undefined,
    );
  };
  return { isCopied: copies > 0, copy };
}
