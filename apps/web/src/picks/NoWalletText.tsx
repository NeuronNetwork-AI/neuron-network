import { isTouchScreen, PHANTOM_DOWNLOAD, phantomAppLink } from "../wallet/phantomAppLink.ts";

function PhantomLink({ href, text }: { readonly href: string; readonly text: string }) {
  return (
    <a href={href} target="_blank" rel="noopener">
      {text}
    </a>
  );
}

export function NoWalletText() {
  if (isTouchScreen()) {
    return (
      <>
        This browser has no Solana wallet.{" "}
        <PhantomLink href={phantomAppLink()} text="Open this page in Phantom" />, a free one, to
        send picks.
      </>
    );
  }
  return (
    <>
      This browser has no Solana wallet. <PhantomLink href={PHANTOM_DOWNLOAD} text="Phantom" /> is a
      free one. Install it, then reload this page.
    </>
  );
}
