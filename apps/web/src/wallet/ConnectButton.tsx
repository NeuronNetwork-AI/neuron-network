import type { KeyboardEvent, MouseEvent } from "react";
import { PROFILE } from "../chrome/links.ts";
import { useDismiss } from "../chrome/useDismiss.ts";
import { shortAddress } from "./address.ts";
import { ConnectNoticeText } from "./ConnectNoticeText.tsx";
import { SHOW_ADDRESS_EARLY } from "./earlyAddress.ts";
import { useConnect } from "./useConnect.ts";
import { useWallet } from "./useWallet.ts";
import type { WalletState } from "./WalletSession.ts";

function addressOf(state: WalletState): string | null {
  if (state.kind === "none") return null;
  return shortAddress(state.kind === "connected" ? state.wallet.address : state.address);
}

function labelOf(address: string | null, isConnecting: boolean): readonly [string, string] {
  if (address) return [address, ""];
  return isConnecting ? ["Connecting…", ""] : ["Connect", "wallet"];
}

function pressOnSpace(event: KeyboardEvent<HTMLAnchorElement>): void {
  if (event.key !== " ") return;
  event.preventDefault();
  event.currentTarget.click();
}

export function ConnectButton() {
  const { isConnecting, notice, pick, press, close } = useConnect();
  const address = addressOf(useWallet());
  const isOpen = !address && notice.kind !== "closed";
  const { area, opener } = useDismiss<HTMLAnchorElement>(isOpen, close);
  const [word, more] = labelOf(address, isConnecting);

  const connectHere = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    press();
  };
  const connectAction = {
    role: "button",
    "aria-expanded": isOpen,
    "aria-label": "Connect wallet to Neuron Network",
    onClick: connectHere,
    onKeyDown: pressOnSpace,
  };
  const profileLink = { "aria-label": `Your profile, wallet ${address}` };

  return (
    <div className="nav__wallet" ref={area}>
      <a
        className="btn btn--primary btn--small"
        href={PROFILE}
        ref={opener}
        {...(address ? profileLink : connectAction)}
      >
        <span suppressHydrationWarning>{word}</span>{" "}
        <span className="nav__wallet-more" suppressHydrationWarning>
          {more}
        </span>
      </a>
      <script dangerouslySetInnerHTML={{ __html: SHOW_ADDRESS_EARLY }} />
      <div className="nav__pop glass" aria-live="polite" hidden={!isOpen}>
        {isOpen && <ConnectNoticeText notice={notice} onPick={pick} />}
      </div>
    </div>
  );
}
