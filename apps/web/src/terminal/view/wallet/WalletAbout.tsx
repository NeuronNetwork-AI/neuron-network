import type { Desk } from "../../desk/Desk.ts";
import { usePart } from "../useDesk.ts";
import { ledeOf, titleOf } from "./aboutWords.ts";

export function WalletAbout({ desk }: { readonly desk: Desk }) {
  const model = usePart(desk, (state) => state.walletWindow.about?.model ?? null);
  const openedAt = usePart(desk, (state) => state.walletWindow.about?.openedAt);
  return (
    <>
      <h2 id="wallet-h">{titleOf(model)}</h2>
      <p className="wallet__lede">{openedAt === undefined ? "" : ledeOf(model, openedAt)}</p>
      <ol className="wallet__steps">
        <li>
          <span>01</span>
          <span>Pick your wallet below.</span>
        </li>
        <li>
          <span>02</span>
          <span>Approve the sign-in message. Signing it is free and moves no funds.</span>
        </li>
      </ol>
    </>
  );
}
