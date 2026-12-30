import { useLayoutEffect } from "react";
import type { Desk } from "../../desk/Desk.ts";
import { usePart } from "../useDesk.ts";
import { EntryView } from "./EntryView.tsx";

export function Log({ desk }: { readonly desk: Desk }) {
  const panes = usePart(desk, (state) => state.conversation.panes);
  const picked = usePart(desk, (state) => state.receipt?.key);
  const isWriting = usePart(desk, (state) =>
    state.conversation.panes.some((pane) =>
      pane.entries.some((entry) => entry.kind === "turn" && entry.turn.work !== null),
    ),
  );
  useLayoutEffect(() => desk.bottom.afterGrowing(), [desk, panes]);
  return (
    <div
      className="log"
      role="log"
      aria-label="Your conversation"
      aria-busy={isWriting || undefined}
    >
      {panes.map((pane) => (
        <div className="pane" key={pane.key}>
          {pane.entries.map((entry) => (
            <EntryView key={entry.key} desk={desk} entry={entry} isPicked={entry.key === picked} />
          ))}
        </div>
      ))}
    </div>
  );
}
