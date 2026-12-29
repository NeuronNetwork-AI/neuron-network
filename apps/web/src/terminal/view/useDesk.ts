import { useCallback, useLayoutEffect, useState } from "react";
import { useServices } from "../../page/services.ts";
import { deviceStorage } from "../../page/deviceStorage.ts";
import { useRefreshWhileVisible } from "../../page/useRefreshWhileVisible.ts";
import { useStored } from "../../state/useStored.ts";
import { Desk } from "../desk/Desk.ts";
import { refresh, start } from "../desk/start.ts";
import { INITIAL } from "../desk/state.ts";
import type { TerminalState } from "../desk/state.ts";

const REFRESH_MS = 20_000;

export function usePart<Part>(desk: Desk, select: (state: TerminalState) => Part): Part {
  return useStored(desk, INITIAL, select);
}

export function useDesk(): Desk {
  const { server, wallet } = useServices();
  const [desk] = useState(
    () =>
      new Desk({
        server,
        wallet,
        tab: deviceStorage(() => sessionStorage),
        device: deviceStorage(() => localStorage),
      }),
  );
  useLayoutEffect(() => start(desk), [desk]);
  useRefreshWhileVisible(
    useCallback(() => void refresh(desk), [desk]),
    REFRESH_MS,
  );
  return desk;
}
