import type { ReactNode } from "react";
import type { ConnectNotice } from "../wallet/connectNotice.ts";
import { isTouchScreen, PHANTOM_DOWNLOAD, phantomAppLink } from "../wallet/phantomAppLink.ts";

function getWalletText(): ReactNode {
  if (isTouchScreen()) {
    return (
      <>
        This browser has no Solana wallet.{" "}
        <a href={phantomAppLink()} target="_blank" rel="noopener">
          Open this page in Phantom
        </a>
        , a free one, to see your profile.
      </>
    );
  }
  return (
    <>
      This browser has no Solana wallet.{" "}
      <a href={PHANTOM_DOWNLOAD} target="_blank" rel="noopener">
        Phantom
      </a>{" "}
      is a free one. Install it, then reload this page.
    </>
  );
}

function textFor(notice: ConnectNotice): ReactNode {
  switch (notice.kind) {
    case "closed":
      return "Connecting a Solana wallet is free and moves no funds.";
    case "pick":
      return "Pick the wallet to use.";
    case "refused":
      return "The wallet didn't connect. Nothing was shared.";
    case "no-wallet":
      return getWalletText();
  }
}

export function ConnectNote({ notice }: { readonly notice: ConnectNotice }) {
  const isTold = notice.kind === "refused" || notice.kind === "no-wallet";
  return (
    <p className={isTold ? "panel__note is-told" : "panel__note"} role="status" aria-live="polite">
      {textFor(notice)}
    </p>
  );
}
