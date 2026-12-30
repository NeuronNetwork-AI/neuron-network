import { shortAddress } from "../../wallet/address.ts";
import { restAskNote } from "./askNotes.ts";
import type { BarProps } from "./barProps.ts";
import { modeOf, switchLabel } from "./barView.ts";
import { disconnect } from "./walletSteps.ts";

export function BarFoot({ desk, state }: BarProps) {
  const { me, profile, guests, asks } = state;
  const flip = () => {
    desk.change({ chosen: modeOf(state) === "character" ? "ask" : "character" });
    restAskNote(desk);
    desk.requestFocus();
  };
  return (
    <p className="bar__foot" hidden={!me}>
      <a className="bar__link" data-bar-me="" href={guests ? "/profile/" : undefined}>
        {me && (profile?.name ?? shortAddress(me.address))}
      </a>
      <button type="button" className="bar__link" hidden={!(guests && asks)} onClick={flip}>
        {me && switchLabel(state)}
      </button>
      <button type="button" className="bar__link" onClick={() => disconnect(desk)}>
        Disconnect
      </button>
    </p>
  );
}
