import { useEffect, useRef } from "react";
import { PHANTOM_DOWNLOAD, phantomAppLink } from "../wallet/phantomAppLink.ts";
import type { Told } from "./told.ts";
import { TxLink } from "./TxLink.tsx";

type ChooseProps = Omit<Extract<Told, { kind: "choose" }>, "kind">;
type SentProps = Omit<Extract<Told, { kind: "sent" }>, "kind">;

function Choose({ choices, onPick }: ChooseProps) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), [choices]);
  return (
    <>
      <p>Pick the wallet to use.</p>
      <div className="cu__choices">
        {choices.map((choice, index) => (
          <button
            key={choice.name}
            type="button"
            className="btn btn--secondary btn--small"
            ref={index === 0 ? first : null}
            onClick={() => onPick(choice)}
          >
            {choice.icon && <img src={choice.icon} alt="" width={20} height={20} />}
            {choice.name}
          </button>
        ))}
      </div>
    </>
  );
}

function NoWallet({ isTouch }: { readonly isTouch: boolean }) {
  if (isTouch) {
    return (
      <p>
        This browser has no Solana wallet.{" "}
        <a rel="noopener" href={phantomAppLink()}>
          Open this page in Phantom
        </a>{" "}
        to remove them.
      </p>
    );
  }
  return (
    <p>
      This browser has no Solana wallet. Install one, such as{" "}
      <a rel="noopener" href={PHANTOM_DOWNLOAD}>
        Phantom
      </a>
      , then reload this page.
    </p>
  );
}

function Sent({ text, signatures }: SentProps) {
  return (
    <p className="cu__ok">
      {text}{" "}
      {signatures.map((sig, index) => (
        <TxLink
          key={sig}
          sig={sig}
          {...(signatures.length > 1 && { text: `Transaction ${index + 1}` })}
        />
      ))}
    </p>
  );
}

export function ToldText({ told }: { readonly told: Told }) {
  switch (told.kind) {
    case "nothing":
      return null;
    case "said":
      return <p>{told.text}</p>;
    case "no-wallet":
      return <NoWallet isTouch={told.isTouch} />;
    case "choose":
      return <Choose choices={told.choices} onPick={told.onPick} />;
    case "sent":
      return <Sent text={told.text} signatures={told.signatures} />;
  }
}
