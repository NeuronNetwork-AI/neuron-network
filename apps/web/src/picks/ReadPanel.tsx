import { LineShown } from "./LineShown.tsx";
import { isAllMarked, MARK_LABELS, MARKS } from "./marks.ts";
import { goBack, markLine, seeAll } from "./markSteps.ts";
import { PanelNote } from "./PanelNote.tsx";
import type { PicksDesk } from "./PicksDesk.ts";
import type { Dealt, PicksState } from "./picksState.ts";
import { useShownPanel } from "./useShownPanel.ts";

type ReadPanelProps = {
  readonly state: PicksState;
  readonly desk: PicksDesk;
};

function pipLook(dealt: Dealt, index: number): string {
  if (index === dealt.at) return "is-now";
  return dealt.marks[index] ? "is-marked" : "";
}

function Progress({ dealt }: { readonly dealt: Dealt | null }) {
  return (
    <div className="progress">
      <h2 className="caption" id="read-h" tabIndex={-1}>
        {dealt ? `Line ${dealt.at + 1} of ${dealt.sheet.lines.length}` : "Line 1 of 10"}
      </h2>
      <ol className="pips" aria-hidden="true">
        {dealt?.sheet.lines.map((_, index) => (
          <li key={index} className={pipLook(dealt, index)} />
        ))}
      </ol>
    </div>
  );
}

function Choices({ state, desk }: ReadPanelProps) {
  const chosen = state.dealt?.marks[state.dealt.at];
  return (
    <div className="choices" role="group" aria-label="Your pick for this line">
      {MARKS.map((mark) => (
        <button
          key={mark}
          type="button"
          className="btn btn--secondary choice"
          aria-pressed={state.dealt ? chosen === mark : undefined}
          onClick={() => markLine(desk, mark)}
        >
          {MARK_LABELS[mark]}
        </button>
      ))}
    </div>
  );
}

export function ReadPanel({ state, desk }: ReadPanelProps) {
  const panel = useShownPanel(state.panel === "read", state.turn);
  const { dealt } = state;
  return (
    <section
      className="card panel"
      aria-labelledby="read-h"
      hidden={state.panel !== "read"}
      ref={panel}
    >
      <Progress dealt={dealt} />
      <LineShown line={dealt?.sheet.lines[dealt.at]} />
      <Choices state={state} desk={desk} />
      <div className="panel__foot">
        <button
          type="button"
          className="link"
          disabled={dealt?.at === 0}
          onClick={() => goBack(desk)}
        >
          Back a line
        </button>
        <button
          type="button"
          className="link"
          hidden={!dealt || !isAllMarked(dealt.marks)}
          onClick={() => seeAll(desk)}
        >
          See all ten picks
        </button>
      </div>
      <PanelNote />
    </section>
  );
}
