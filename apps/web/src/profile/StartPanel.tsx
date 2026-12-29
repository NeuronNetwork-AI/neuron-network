import type { RefObject } from "react";
import { ConnectNote } from "./ConnectNote.tsx";
import { useConnectHere } from "./useConnectHere.ts";

type ConnectButtonRef = RefObject<HTMLButtonElement | null>;

type StartPanelProps = {
  readonly hidden: boolean;
  readonly isConnected: boolean;
  readonly connectButton: ConnectButtonRef;
};

function ConnectHere({ button }: { readonly button: ConnectButtonRef }) {
  const { notice, choices, press, pick } = useConnectHere();
  return (
    <>
      <div className="panel__row">
        <button type="button" className="btn btn--primary" ref={button} onClick={press}>
          Connect wallet
        </button>
        <a className="btn btn--secondary" href="/story/">
          Read the story
        </a>
      </div>
      <div className="panel__row" hidden={choices.length === 0}>
        {choices.map((choice) => (
          <button
            key={choice.name}
            type="button"
            className="btn btn--secondary btn--small wallet"
            onClick={() => pick(choice)}
          >
            {choice.icon && <img src={choice.icon} alt="" />}
            {choice.name}
          </button>
        ))}
      </div>
      <ConnectNote notice={notice} />
    </>
  );
}

export function StartPanel({ hidden, isConnected, connectButton }: StartPanelProps) {
  return (
    <section className="card panel" aria-labelledby="start-h" hidden={hidden}>
      <h2 className="panel__h" id="start-h">
        What a profile holds
      </h2>
      <ul className="facts">
        <li>
          <b>Your character.</b> You can make one character, send it into the live story and change
          it later.
        </li>
        <li>
          <b>Your activity.</b> Your profile lists the lines your character said, the questions you
          asked the characters and the lines you marked.
        </li>
        <li>
          <b>Your name.</b> Adding a name is optional. Without one, your profile shows a short form
          of your wallet address.
        </li>
      </ul>
      {!isConnected && <ConnectHere button={connectButton} />}
    </section>
  );
}
