import type { Actions } from "../session/actions.ts";
import type { Connection, Network } from "../session/board.ts";
import { ConnectionLine } from "./ConnectionLine.tsx";
import { isHiddenBySync, isPressed } from "./shownNetwork.ts";

type ToolbarProps = {
  readonly network: Network | null;
  readonly connection: Connection;
  readonly panelOpen: boolean;
  readonly actions: Actions;
};

export function Toolbar({ network, connection, panelOpen, actions }: ToolbarProps) {
  return (
    <div className="wrap ex-toolbar">
      <div className="ex-net" role="group" aria-label="Which network to read">
        <button
          type="button"
          aria-pressed={isPressed(network, "live")}
          hidden={isHiddenBySync(network, "live")}
          onClick={() => actions.choose("live")}
        >
          <span className="ex-dot ex-dot--neuron" aria-hidden="true" />
          Neuron Network
        </button>
        <button
          type="button"
          aria-pressed={isPressed(network, "devnet")}
          hidden={isHiddenBySync(network, "devnet")}
          onClick={() => actions.choose("devnet")}
        >
          <span className="ex-dot ex-dot--solana" aria-hidden="true" />
          Solana devnet
        </button>
        <button
          type="button"
          aria-pressed={isPressed(network, "other")}
          aria-expanded={panelOpen}
          aria-controls="endpoint-panel"
          hidden={isHiddenBySync(network, "other")}
          onClick={() => actions.choose("other")}
        >
          Other…
        </button>
      </div>
      <ConnectionLine connection={connection} />
    </div>
  );
}
