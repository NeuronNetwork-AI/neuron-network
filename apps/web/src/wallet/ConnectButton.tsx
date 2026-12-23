import { useEffect, useRef } from "react";
import type { KeyboardEvent, MouseEvent } from "react";
import { PROFILE } from "../chrome/links.ts";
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

function useCloseFromOutside(isOpen: boolean, close: () => void) {
  const area = useRef<HTMLDivElement>(null);
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (!isOpen) return undefined;
    const closeOnClick = ({ target }: Event) => {
      if (target instanceof Node && !area.current?.contains(target)) close();
    };
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      close();
      link.current?.focus();
    };
    document.addEventListener("click", closeOnClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("click", closeOnClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [isOpen, close]);
  return { area, link };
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
  const { area, link } = useCloseFromOutside(isOpen, close);

  const connectHere = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    press();
  };
  const connectAction = {
    role: "button",
    "aria-expanded": isOpen,
    "aria-label": "Connect a Solana wallet",
    onClick: connectHere,
    onKeyDown: pressOnSpace,
  };
  const profileLink = { "aria-label": `Your profile, wallet ${address}` };

  return (
    <div className="nav__wallet" ref={area}>
      <a
        className="btn btn--outline btn--small"
        href={PROFILE}
        ref={link}
        suppressHydrationWarning
        {...(address ? profileLink : connectAction)}
      >
        {address ?? (isConnecting ? "Connecting…" : "Connect")}
      </a>
      <script dangerouslySetInnerHTML={{ __html: SHOW_ADDRESS_EARLY }} />
      <div className="nav__pop" aria-live="polite" hidden={!isOpen}>
        {isOpen && <ConnectNoticeText notice={notice} onPick={pick} />}
      </div>
    </div>
  );
}
