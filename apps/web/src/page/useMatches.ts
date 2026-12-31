import { useCallback, useSyncExternalStore } from "react";

export function useMatches(query: string): boolean {
  const subscribe = useCallback(
    (hear: () => void) => {
      const screen = matchMedia(query);
      screen.addEventListener("change", hear);
      return () => screen.removeEventListener("change", hear);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => matchMedia(query).matches,
    () => false,
  );
}
