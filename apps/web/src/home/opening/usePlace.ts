import { useCallback, useMemo, useState } from "react";

const MIDDLE_OF_SCREEN = "-50% 0px -50% 0px";

export const HERO = -1;

export function usePlace(steps: number) {
  const [place, setPlace] = useState(HERO);
  const watchFor = useCallback(
    (here: number) => (element: HTMLElement | null) => {
      if (!element || !("IntersectionObserver" in window)) return () => undefined;
      const middle = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) setPlace(here);
        },
        { rootMargin: MIDDLE_OF_SCREEN },
      );
      middle.observe(element);
      return () => middle.disconnect();
    },
    [],
  );
  const watchHero = useMemo(() => watchFor(HERO), [watchFor]);
  const watchers = useMemo(
    () => Array.from({ length: steps }, (_, step) => watchFor(step)),
    [watchFor, steps],
  );
  const watchStep = useCallback(
    (step: number) => watchers[step] ?? watchHero,
    [watchers, watchHero],
  );
  return { place, watchHero, watchStep };
}
