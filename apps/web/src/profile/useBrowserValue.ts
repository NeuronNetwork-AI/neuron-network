import { useSyncExternalStore } from "react";

const neverChanges = () => () => undefined;

export function useBrowserValue<Value>(read: () => Value, whileDrawing: Value): Value {
  return useSyncExternalStore(neverChanges, read, () => whileDrawing);
}
