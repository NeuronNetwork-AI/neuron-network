import { useEffect, useState } from "react";
import type { Work } from "../state/logEntries.ts";

const FOLD_MS = 400;

export function WorkText({ work }: { readonly work: Work }) {
  const [isFolded, setFolded] = useState(false);
  useEffect(() => {
    if (!work.isGone) return undefined;
    const timer = setTimeout(() => setFolded(true), FOLD_MS);
    return () => {
      clearTimeout(timer);
      setFolded(false);
    };
  }, [work.isGone]);
  if (isFolded) return null;
  return <span className={work.isGone ? "l__work is-gone" : "l__work"}>{work.text}</span>;
}
