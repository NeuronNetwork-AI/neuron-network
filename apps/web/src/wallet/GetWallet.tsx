import { isTouchScreen, PHANTOM_DOWNLOAD, phantomAppLink } from "./phantomAppLink.ts";

export function GetWallet() {
  if (isTouchScreen()) {
    return (
      <p>
        This browser has no Solana wallet.{" "}
        <a href={phantomAppLink()} rel="noopener">
          Open this page in Phantom
        </a>
        , a free one, to connect.
      </p>
    );
  }
  return (
    <p>
      This browser has no Solana wallet.{" "}
      <a href={PHANTOM_DOWNLOAD} rel="noopener">
        Phantom
      </a>{" "}
      is a free one. Install it, then reload this page.
    </p>
  );
}
