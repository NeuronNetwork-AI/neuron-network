import { useEffect, useState } from "react";

const ARRIVING_MS = 400;

export function useIsNew(startsNew: boolean): boolean {
  const [isNew, setNew] = useState(startsNew);
  useEffect(() => {
    if (!isNew) return undefined;
    const timer = setTimeout(() => setNew(false), ARRIVING_MS);
    return () => clearTimeout(timer);
  }, [isNew]);
  return isNew;
}

export const classes = (...names: readonly (string | false)[]) => names.filter(Boolean).join(" ");
