const isTouchScreen = () => window.matchMedia("(pointer: coarse)").matches;

function phantomAppLink(): string {
  const page = encodeURIComponent(location.href);
  return `https://phantom.app/ul/browse/${page}?ref=${encodeURIComponent(location.origin)}`;
}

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
      <a href="https://phantom.app/download" rel="noopener">
        Phantom
      </a>{" "}
      is a free one. Install it, then reload this page.
    </p>
  );
}
