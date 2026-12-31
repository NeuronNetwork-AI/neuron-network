import { useSyncExternalStore } from "react";
import { useServices } from "../page/services.ts";

export function UpdatingLine() {
  const { restarts } = useServices();
  const isUpdating = useSyncExternalStore(restarts.subscribe, restarts.isUpdating, () => false);
  return (
    <div className={isUpdating ? "updating is-on" : "updating"} role="status">
      {isUpdating && "Updating, back in a moment"}
    </div>
  );
}
