import { isTouchScreen, PHANTOM_DOWNLOAD, phantomAppLink } from "../../../wallet/phantomAppLink.ts";

export function NoWallet() {
  const isTouch = isTouchScreen();
  return (
    <p className="wallet__none">
      {"This browser has no Solana wallet. "}
      <a rel="noopener" href={isTouch ? phantomAppLink() : PHANTOM_DOWNLOAD}>
        {isTouch ? "Open this page in Phantom" : "Phantom"}
      </a>
      {isTouch ? ", a free one, to connect." : " is a free one. Install it, then reload this page."}
    </p>
  );
}
