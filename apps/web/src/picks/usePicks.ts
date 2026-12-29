import { useEffect, useState, useSyncExternalStore } from "react";
import { useServices } from "../page/services.ts";
import { PicksDesk } from "./PicksDesk.ts";
import { INITIAL_PICKS } from "./picksState.ts";
import type { PicksState } from "./picksState.ts";
import { adoptWallet, openPicks } from "./startSteps.ts";

export function usePicks(): readonly [PicksState, PicksDesk] {
  const { server, wallet } = useServices();
  const [desk] = useState(() => new PicksDesk(server, wallet));
  const state = useSyncExternalStore(desk.subscribe, desk.state, () => INITIAL_PICKS);
  useEffect(() => {
    const adopt = () => adoptWallet(desk);
    const stop = wallet.subscribe(() => void setTimeout(adopt, 0));
    void wallet.resume().then(adopt);
    void openPicks(desk);
    return stop;
  }, [desk, wallet]);
  return [state, desk];
}
