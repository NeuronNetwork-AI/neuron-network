import type { Desk } from "../../desk/Desk.ts";
import { usePart } from "../useDesk.ts";
import { ledeOf } from "./aboutWords.ts";

export function WalletAbout({ desk }: { readonly desk: Desk }) {
  const models = usePart(desk, (state) => state.models);
  const openedAt = usePart(desk, (state) => state.walletWindow.about?.openedAt);
  return <p className="wallet__lede">{openedAt === undefined ? "" : ledeOf(models, openedAt)}</p>;
}
