import { connectWallet, pressStart } from "./dealSteps.ts";
import type { PicksDesk } from "./PicksDesk.ts";
import type { PicksState } from "./picksState.ts";
import { StartNoteLine } from "./StartNoteLine.tsx";
import { disconnect, tryAgain } from "./startSteps.ts";
import { useShownPanel } from "./useShownPanel.ts";

type StartPanelProps = {
  readonly state: PicksState;
  readonly desk: PicksDesk;
};

function Steps() {
  return (
    <ol className="steps">
      <li>
        <b>Connect a Solana wallet.</b> Your wallet identifies you as the reader. Connecting it is
        free and moves no funds.
      </li>
      <li>
        <b>Read ten lines.</b> Each one comes with the lines before it and the question the model
        was asked.
      </li>
      <li>
        <b>Sign your picks.</b> Your wallet signs all ten at once, which is free. They are saved in
        a public log with your wallet address.
      </li>
    </ol>
  );
}

function WalletList({ state, desk }: StartPanelProps) {
  const { choices } = state.start;
  return (
    <div className="panel__row" hidden={choices.length === 0}>
      {choices.map((choice) => (
        <button
          key={choice.name}
          type="button"
          className="btn btn--secondary btn--small wallet"
          onClick={() => void connectWallet(desk, choice)}
        >
          {choice.icon && <img src={choice.icon} alt="" />}
          {choice.name}
        </button>
      ))}
    </div>
  );
}

export function StartPanel({ state, desk }: StartPanelProps) {
  const panel = useShownPanel(state.panel === "start", state.turn);
  const isClosed = state.opening.kind !== "open" || state.busy !== null;
  return (
    <section
      className="card panel"
      aria-labelledby="start-h"
      hidden={state.panel !== "start"}
      ref={panel}
    >
      <h2 className="panel__h" id="start-h">
        How it works
      </h2>
      <Steps />
      <div className="panel__row">
        <button
          type="button"
          className="btn btn--primary"
          disabled={isClosed}
          onClick={() => pressStart(desk)}
        >
          {state.start.hasWallet ? "Read ten lines" : "Connect wallet"}
        </button>
        <a className="btn btn--secondary" href="/story/">
          Read the story
        </a>
      </div>
      <WalletList state={state} desk={desk} />
      <StartNoteLine
        note={state.start.note}
        onTryAgain={() => tryAgain(desk)}
        onDisconnect={() => disconnect(desk)}
      />
    </section>
  );
}
