import { useEffect, useRef } from "react";
import type { ConnectNotice } from "./connectNotice.ts";
import { GetWallet } from "./GetWallet.tsx";
import type { WalletChoice } from "./wallet.ts";

type PickProps = {
  readonly choices: readonly WalletChoice[];
  readonly onPick: (choice: WalletChoice) => void;
};

type ConnectNoticeTextProps = {
  readonly notice: ConnectNotice;
  readonly onPick: PickProps["onPick"];
};

function PickWallet({ choices, onPick }: PickProps) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <>
      <p>Pick the wallet to use. Connecting is free and moves no funds.</p>
      {choices.map((choice, index) => (
        <button
          key={choice.name}
          type="button"
          className="btn btn--secondary btn--small nav__choice"
          ref={index === 0 ? first : null}
          onClick={() => onPick(choice)}
        >
          {choice.icon && <img src={choice.icon} alt="" />}
          {choice.name}
        </button>
      ))}
    </>
  );
}

export function ConnectNoticeText({ notice, onPick }: ConnectNoticeTextProps) {
  switch (notice.kind) {
    case "closed":
      return null;
    case "no-wallet":
      return <GetWallet />;
    case "refused":
      return <p>The wallet didn&apos;t connect. Nothing was shared.</p>;
    case "pick":
      return <PickWallet choices={notice.choices} onPick={onPick} />;
  }
}
