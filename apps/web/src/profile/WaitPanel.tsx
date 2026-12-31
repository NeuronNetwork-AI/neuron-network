import { shortAddress } from "../wallet/address.ts";
import type { Waiting } from "./profileView.ts";

type WaitPanelProps = {
  readonly waiting: Waiting | null;
  readonly connectedAs: string | null;
  readonly onRetry: () => void;
  readonly onLeave: () => void;
};

export function WaitPanel({ waiting, connectedAs, onRetry, onLeave }: WaitPanelProps) {
  return (
    <section className="card panel" aria-live="polite" hidden={!waiting}>
      <p className="panel__lede">{waiting?.text}</p>
      <div className="panel__row" hidden={!waiting?.canRetry}>
        <button type="button" className="btn btn--primary" onClick={onRetry}>
          Try again
        </button>
      </div>
      <div className="panel__row" hidden={!waiting?.canJoin}>
        <a className="btn btn--primary" href="/story/#character">
          Put your character in the story
        </a>
      </div>
      <p className="panel__note" hidden={!connectedAs}>
        Connected as <code>{connectedAs && shortAddress(connectedAs)}</code>.{" "}
        <button type="button" className="link" onClick={onLeave}>
          Disconnect
        </button>
      </p>
    </section>
  );
}
