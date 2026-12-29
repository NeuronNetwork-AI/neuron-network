import { useEffect, useState } from "react";
import { useServices } from "../page/services.ts";
import { CLOSED, stepFor } from "./connectNotice.ts";
import type { ConnectNotice } from "./connectNotice.ts";
import type { WalletChoice } from "./wallet.ts";

export type Connect = {
  readonly isConnecting: boolean;
  readonly notice: ConnectNotice;
  readonly pick: (choice: WalletChoice) => void;
  readonly press: () => void;
  readonly close: () => void;
};

export function useConnect(): Connect {
  const { wallet } = useServices();
  const [isConnecting, setConnecting] = useState(false);
  const [notice, setNotice] = useState<ConnectNotice>(CLOSED);

  useEffect(() => void wallet.resume(), [wallet]);

  const connect = async (choice: WalletChoice) => {
    setConnecting(true);
    setNotice(CLOSED);
    await wallet.connect(choice).catch(() => setNotice({ kind: "refused" }));
    setConnecting(false);
  };

  const press = () => {
    if (isConnecting) return;
    if (notice.kind !== "closed") return setNotice(CLOSED);
    const step = stepFor(wallet.choices());
    if (step.kind === "connect") return void connect(step.choice);
    setNotice(step);
  };

  return {
    isConnecting,
    notice,
    press,
    pick: (choice) => void connect(choice),
    close: () => setNotice(CLOSED),
  };
}
