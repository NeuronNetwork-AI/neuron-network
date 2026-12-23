import { useState } from "react";
import { useBrowserValue } from "../../profile/useBrowserValue.ts";

function onceAsked(ask: () => boolean): () => boolean {
  let answer: boolean | undefined;
  return () => (answer ??= ask());
}

export function useBrowserFact(ask: () => boolean): boolean | null {
  const [read] = useState(() => onceAsked(ask));
  return useBrowserValue<boolean | null>(read, null);
}
