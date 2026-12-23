import { useState } from "react";
import { useServices } from "../page/services.ts";
import { shortAddress } from "../wallet/address.ts";
import { useWallet } from "../wallet/useWallet.ts";
import { NOTHING_TOLD } from "./told.ts";
import type { Told } from "./told.ts";
import { ToldText } from "./ToldText.tsx";
import { connectWallet } from "./walletFor.ts";

const LABEL = "the wallet you have connected";

function useMine(onFound: (address: string) => void) {
  const { wallet } = useServices();
  const [picking, setPicking] = useState<Told | null>(null);
  const find = async () => {
    setPicking((told) => told ?? NOTHING_TOLD);
    const found =
      wallet.current() ?? (await wallet.resume()) ?? (await connectWallet(wallet, setPicking));
    if (!found) return;
    setPicking(null);
    onFound(found.address);
  };
  return { picking, find: () => void find() };
}

export function MineButton({ onFound }: { readonly onFound: (address: string) => void }) {
  const state = useWallet();
  const { picking, find } = useMine(onFound);
  return (
    <>
      <p className="cu__mine">
        <button type="button" className="cu__link" onClick={find}>
          {state.kind === "connected"
            ? `Check ${shortAddress(state.wallet.address)}, ${LABEL}`
            : `Check ${LABEL}`}
        </button>
      </p>
      <div className="cu__pick" hidden={!picking}>
        {picking && <ToldText told={picking} />}
      </div>
    </>
  );
}
