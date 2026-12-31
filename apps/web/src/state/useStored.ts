import { useSyncExternalStore } from "react";
import type { ValueStore } from "./ValueStore.ts";

export function useStored<State extends object, Part>(
  store: ValueStore<State>,
  initial: State,
  select: (state: State) => Part,
): Part {
  return useSyncExternalStore(
    store.subscribe,
    () => select(store.state()),
    () => select(initial),
  );
}
