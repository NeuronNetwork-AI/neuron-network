import { memo } from "react";
import type { AskerEntry, LogEntry } from "../state/logEntries.ts";
import { StoryLine } from "./StoryLine.tsx";

function Asker({ entry }: { readonly entry: AskerEntry }) {
  const { who, wallet, body, isNew } = entry;
  return (
    <p className={isNew ? "l l--ask is-new" : "l l--ask"}>
      <span className="l__who">
        {wallet ? <a href={`/profile/?wallet=${encodeURIComponent(wallet)}`}>{who}</a> : who}
      </span>
      <span className="l__body">{body}</span>
    </p>
  );
}

function Entry({ entry }: { readonly entry: LogEntry }) {
  switch (entry.kind) {
    case "note":
      return <p className={entry.style}>{entry.text}</p>;
    case "asker":
      return <Asker entry={entry} />;
    case "line":
      return <StoryLine line={entry} />;
  }
}

export const LogEntryView = memo(Entry);
