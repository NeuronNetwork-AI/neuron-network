import type { Actions } from "../session/actions.ts";
import type { Network } from "../session/board.ts";
import { isHiddenBySync, netNameOf } from "./shownNetwork.ts";

type FallbackProps = { readonly network: Network | null; readonly actions: Actions };

export function Fallback({ network, actions }: FallbackProps) {
  const isShown = network !== null && network.fellBack && netNameOf(network) === "devnet";
  return (
    <p className="fine ex-fallback" hidden={!isShown}>
      The live characters can&apos;t be reached right now, so this is Solana devnet.{" "}
      <button
        type="button"
        className="linklike"
        hidden={isHiddenBySync(network, "live")}
        onClick={() => actions.choose("live")}
      >
        Try Neuron Network again
      </button>
    </p>
  );
}
