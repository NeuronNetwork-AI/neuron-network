import { shortAddress } from "../wallet/address.ts";
import { openLine } from "./markSteps.ts";
import { PanelNote } from "./PanelNote.tsx";
import type { PicksDesk } from "./PicksDesk.ts";
import type { PicksState } from "./picksState.ts";
import { ReviewList } from "./ReviewList.tsx";
import { sendPicks } from "./sendSteps.ts";
import { useShownPanel } from "./useShownPanel.ts";

type ReviewPanelProps = {
  readonly state: PicksState;
  readonly desk: PicksDesk;
};

function ReviewNoteLine({ state }: Pick<ReviewPanelProps, "state">) {
  const { reviewNote, me } = state;
  if (reviewNote.kind === "told") return <PanelNote isTold>{reviewNote.text}</PanelNote>;
  return (
    <PanelNote>
      {me && `Picking as ${shortAddress(me.address)}. Signing is free and moves no funds.`}
    </PanelNote>
  );
}

export function ReviewPanel({ state, desk }: ReviewPanelProps) {
  const panel = useShownPanel(state.panel === "review", state.turn);
  return (
    <section
      className="card panel"
      aria-labelledby="review-h"
      hidden={state.panel !== "review"}
      ref={panel}
    >
      <h2 className="panel__h" id="review-h" tabIndex={-1}>
        Your ten picks
      </h2>
      <p className="panel__lede">
        Choose a line to change its pick. When they look right, your wallet signs all ten.
      </p>
      <ReviewList dealt={state.dealt} onOpen={(at) => openLine(desk, at)} />
      <div className="panel__row">
        <button
          type="button"
          className="btn btn--primary"
          disabled={state.busy === "sending"}
          onClick={() => void sendPicks(desk)}
        >
          Sign and send
        </button>
      </div>
      <ReviewNoteLine state={state} />
    </section>
  );
}
