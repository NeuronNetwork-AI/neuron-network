import { useSyncExternalStore } from "react";
import { useServices } from "../page/services.ts";
import { NO_WALLET } from "./WalletSession.ts";
import type { WalletState } from "./WalletSession.ts";

export function useWallet(): WalletState {
  const { wallet } = useServices();
  return useSyncExternalStore(wallet.subscribe, wallet.state, () => NO_WALLET);
}
