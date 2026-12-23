import { shortAddress } from "../wallet/address.ts";
import { deal } from "./dealSteps.ts";
import { logAddressOn, opensNewTab } from "./logAddress.ts";
import { PanelNote } from "./PanelNote.tsx";
import type { PicksDesk } from "./PicksDesk.ts";
import type { DoneNote, PicksState } from "./picksState.ts";
import { useShownPanel } from "./useShownPanel.ts";

type DonePanelProps = {
  readonly state: PicksState;
  readonly desk: PicksDesk;
};

function Thanks({ signedBy, serverAddress }: { signedBy: string; serverAddress: string }) {
  const href = logAddressOn(serverAddress);
  const isElsewhere = opensNewTab(href, location.origin);
  return (
    <>
      Your ten picks are in the public log, signed by {shortAddress(signedBy)}.{" "}
      <a
        href={href}
        target={isElsewhere ? "_blank" : undefined}
        rel={isElsewhere ? "noopener" : undefined}
      >
        See the log
      </a>
      .
    </>
  );
}

function DoneNoteLine({ note }: { readonly note: DoneNote }) {
  switch (note.kind) {
    case "none":
      return <PanelNote />;
    case "getting":
      return (
        <PanelNote isTold>
          <span className="wait">Getting ten lines…</span>
        </PanelNote>
      );
    case "told":
      return <PanelNote isTold>{note.text}</PanelNote>;
  }
}

export function DonePanel({ state, desk }: DonePanelProps) {
  const panel = useShownPanel(state.panel === "done", state.turn);
  return (
    <section
      className="card panel"
      aria-labelledby="done-h"
      hidden={state.panel !== "done"}
      ref={panel}
    >
      <h2 className="panel__h" id="done-h" tabIndex={-1}>
        Your picks are in
      </h2>
      <p className="panel__lede">
        {state.signedBy && <Thanks signedBy={state.signedBy} serverAddress={desk.server.address} />}
      </p>
      <div className="panel__row">
        <button
          type="button"
          className="btn btn--primary"
          disabled={state.busy === "dealing"}
          onClick={() => void deal(desk, "done")}
        >
          Read ten more
        </button>
        <a className="btn btn--secondary" href="/story/">
          Back to the story
        </a>
      </div>
      <DoneNoteLine note={state.doneNote} />
    </section>
  );
}
