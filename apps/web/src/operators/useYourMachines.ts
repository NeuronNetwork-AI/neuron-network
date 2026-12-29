import { useCallback, useEffect, useRef, useState } from "react";
import { useServices } from "../page/services.ts";
import { useWallet } from "../wallet/useWallet.ts";
import { signInToMachines } from "./signInToMachines.ts";
import { afterLook, lookAtMachines, NOTHING_LOOKED_AT } from "./yourMachines.ts";
import type { Look, MachinesView } from "./yourMachines.ts";

const LOOK_EVERY_MS = 30_000;
const PREPARING = "Preparing…";
const APPROVE = "Approve the message in your wallet. Signing it is free and moves no funds.";

function useMachinesView() {
  const { wallet } = useServices();
  const [view, setView] = useState(NOTHING_LOOKED_AT);
  const show = useCallback(
    (found: Look) => {
      const address = wallet.current()?.address ?? null;
      const isForConnected = found.kind === "no-wallet" || found.wallet === address;
      if (isForConnected) setView((shown) => afterLook(shown, found));
    },
    [wallet],
  );
  const say = (note: string) => setView((shown) => ({ ...shown, note, asksToSignIn: false }));
  return { view, show, say };
}

function useOnConnect(act: () => void): void {
  const { kind } = useWallet();
  const before = useRef(kind);
  useEffect(() => {
    const hasJustConnected = before.current === "none" && kind === "connected";
    before.current = kind;
    if (hasJustConnected) act();
  });
}

function useLooks(look: () => void, address: string | null): void {
  useEffect(look, [look, address]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) look();
    }, LOOK_EVERY_MS);
    return () => clearInterval(timer);
  }, [look]);
}

export type YourMachinesView = MachinesView & {
  readonly isConnected: boolean;
  readonly signIn: () => void;
};

export function useYourMachines(): YourMachinesView {
  const { server, wallet, device } = useServices();
  const { kind } = useWallet();
  const address = wallet.current()?.address ?? null;
  const { view, show, say } = useMachinesView();
  const isSigning = useRef(false);
  const look = useCallback(() => {
    if (isSigning.current) return;
    const connected = wallet.current();
    if (!connected) return show({ kind: "no-wallet" });
    void lookAtMachines({ server, device }, connected).then(show);
  }, [server, device, wallet, show]);
  const signIn = () => {
    const connected = wallet.current();
    if (!connected || isSigning.current) return;
    isSigning.current = true;
    say(PREPARING);
    const onAskToSign = () => say(APPROVE);
    const isConnected = () => wallet.current() === connected;
    const keeper = { server, device };
    const signingIn = { keeper, wallet: connected, onAskToSign, isConnected };
    void signInToMachines(signingIn).then((found) => {
      isSigning.current = false;
      return found ? show(found) : look();
    });
  };
  useOnConnect(signIn);
  useLooks(look, address);
  return { ...view, isConnected: kind === "connected", signIn };
}
