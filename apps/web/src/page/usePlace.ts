import { useCallback, useMemo, useRef, useState } from "react";

const DOWN_TO_THE_MIDDLE = "1000000px 0px -50% 0px";

export type Watcher = (element: HTMLElement | null) => () => void;

export const BEFORE_ALL = -1;

export function usePlace(steps: number) {
  const [place, setPlace] = useState<number | null>(null);
  const reached = useRef(new Set<number>());
  const watchFor = useCallback(
    (step: number): Watcher =>
      (element) => {
        if (!element || !("IntersectionObserver" in window)) return () => undefined;
        const above = new IntersectionObserver(
          (entries) => {
            if (entries.at(-1)?.isIntersecting) reached.current.add(step);
            else reached.current.delete(step);
            setPlace(Math.max(BEFORE_ALL, ...reached.current));
          },
          { rootMargin: DOWN_TO_THE_MIDDLE },
        );
        above.observe(element);
        return () => above.disconnect();
      },
    [],
  );
  const watchers = useMemo(
    () => Array.from({ length: steps }, (_, step) => watchFor(step)),
    [watchFor, steps],
  );
  return { place, watchers };
}
