import { useState } from "react";
import { useServices } from "../page/services.ts";
import { CLOSED, stepFor } from "../wallet/connectNotice.ts";
import type { ConnectNotice } from "../wallet/connectNotice.ts";
import type { WalletChoice } from "../wallet/wallet.ts";

export type ConnectHere = {
  readonly notice: ConnectNotice;
  readonly choices: readonly WalletChoice[];
  readonly press: () => void;
  readonly pick: (choice: WalletChoice) => void;
};

export function useConnectHere(): ConnectHere {
  const { wallet } = useServices();
  const [notice, setNotice] = useState<ConnectNotice>(CLOSED);
  const [choices, setChoices] = useState<readonly WalletChoice[]>([]);

  const pick = (choice: WalletChoice) => {
    void wallet.connect(choice).catch(() => setNotice({ kind: "refused" }));
  };

  const press = () => {
    const step = stepFor(wallet.choices());
    if (step.kind === "connect") return pick(step.choice);
    if (step.kind === "pick") setChoices(step.choices);
    setNotice(step);
  };

  return { notice, choices, press, pick };
}
