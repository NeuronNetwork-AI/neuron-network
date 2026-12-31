import { memo } from "react";
import type { Entry } from "../../conversation/entry.ts";
import type { Desk } from "../../desk/Desk.ts";
import { NoteWords } from "./NoteWords.tsx";
import { TurnLines } from "./TurnLines.tsx";
import { classes, useIsNew } from "./useIsNew.ts";

type EntryProps = {
  readonly desk: Desk;
  readonly entry: Entry;
  readonly isPicked: boolean;
};

function Line({ entry }: { readonly entry: Exclude<Entry, { readonly kind: "turn" }> }) {
  const isNew = useIsNew(entry.isNew);
  const isBringing =
    entry.kind === "note" && (entry.note.kind === "bringing" || entry.note.kind === "not-brought");
  const look = classes("m", `m--${entry.kind}`, isNew && "is-new", isBringing && "m--back");
  return (
    <div className={look}>
      {entry.kind === "note" ? <NoteWords note={entry.note} /> : entry.text}
    </div>
  );
}

function View({ desk, entry, isPicked }: EntryProps) {
  if (entry.kind !== "turn") return <Line entry={entry} />;
  return (
    <TurnLines
      desk={desk}
      turn={entry.turn}
      entryKey={entry.key}
      startsNew={entry.isNew}
      isPicked={isPicked}
    />
  );
}

export const EntryView = memo(View);
