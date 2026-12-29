import type { BarPartProps } from "./barProps.ts";
import { closedWords } from "./barWords.ts";
import { connectHere, pressConnect } from "./walletSteps.ts";

export function ClosedRow({ desk, state, refs }: BarPartProps) {
  const { lede, hint } = closedWords(state.guests !== null);
  const isConnected = state.me !== null;
  return (
    <>
      <div className="bar__row" hidden={isConnected}>
        <div className="bar__say">
          <p className="bar__lede">{lede}</p>
          <p className="bar__hint">{hint}</p>
        </div>
        <button
          type="button"
          className="btn btn--primary btn--small"
          ref={refs.connect}
          onClick={() => pressConnect(desk)}
        >
          Connect wallet
        </button>
      </div>
      <div className="bar__row" hidden={isConnected || !state.walletList}>
        {state.walletList?.map((choice) => (
          <button
            key={choice.name}
            type="button"
            className="btn btn--secondary btn--small bar__wallet"
            onClick={() => void connectHere(desk, choice)}
          >
            {choice.icon && <img src={choice.icon} alt="" />}
            {choice.name}
          </button>
        ))}
      </div>
    </>
  );
}
