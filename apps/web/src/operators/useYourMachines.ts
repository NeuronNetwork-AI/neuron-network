import { useCallback, useEffect, useState } from "react";
import { useServices } from "../page/services.ts";
import { useWallet } from "../wallet/useWallet.ts";
import { afterLook, lookAtMachines, NOTHING_LOOKED_AT } from "./yourMachines.ts";
import type { Look, MachinesView } from "./yourMachines.ts";

const LOOK_EVERY_MS = 30_000;

export function useYourMachines(): MachinesView & { readonly isConnected: boolean } {
  const { server, wallet } = useServices();
  const { kind } = useWallet();
  const address = wallet.current()?.address ?? null;
  const [view, setView] = useState(NOTHING_LOOKED_AT);
  const look = useCallback(() => {
    const connected = wallet.current();
    const show = (found: Look) => setView((shown) => afterLook(shown, found));
    if (!connected) return show({ kind: "no-wallet" });
    const { address: asked } = connected;
    void lookAtMachines(server, asked).then((found) => {
      if (wallet.current()?.address === asked) show(found);
    });
  }, [server, wallet]);
  useEffect(look, [look, address]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) look();
    }, LOOK_EVERY_MS);
    return () => clearInterval(timer);
  }, [look]);
  return { ...view, isConnected: kind === "connected" };
}
