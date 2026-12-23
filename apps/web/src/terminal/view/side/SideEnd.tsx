import type { Desk } from "../../desk/Desk.ts";
import { WalletCard } from "./WalletCard.tsx";

export function SideEnd({ desk }: { readonly desk: Desk }) {
  return (
    <div className="side__end">
      <WalletCard desk={desk} />
      <p className="side__links">
        <a href="/docs/llm.html">How it works</a>
        <a href="/licenses/NOTICE.txt">Notices</a>
      </p>
    </div>
  );
}
