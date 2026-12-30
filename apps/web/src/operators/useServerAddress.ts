import { useSyncExternalStore } from "react";
import { useServices } from "../page/services.ts";

const neverChanges = () => () => undefined;

export function useServerAddress(): string {
  const { server } = useServices();
  return useSyncExternalStore(
    neverChanges,
    () => server.address,
    () => "",
  );
}
