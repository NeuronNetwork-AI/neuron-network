import { useLayoutEffect, useRef } from "react";
import type { LogEntry } from "../state/logEntries.ts";
import type { Follower } from "./Follower.ts";
import { LogEntryView } from "./LogEntryView.tsx";
import { LogSkeleton } from "./LogSkeleton.tsx";

const REACHED_BY_KEYBOARD = 0;
const READER_EVENTS = ["wheel", "touchstart", "pointerdown", "keydown"];

type StoryLogProps = {
  readonly entries: readonly LogEntry[] | null;
  readonly follower: Follower;
};

function useFollowing(follower: Follower, entries: StoryLogProps["entries"]) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const log = box.current;
    if (!log) return undefined;
    follower.attach(log);
    const passive = { passive: true };
    READER_EVENTS.forEach((type) => log.addEventListener(type, follower.readerTouched, passive));
    log.addEventListener("scroll", follower.scrolled, passive);
    return () => {
      READER_EVENTS.forEach((type) => log.removeEventListener(type, follower.readerTouched));
      log.removeEventListener("scroll", follower.scrolled);
      follower.attach(null);
    };
  }, [follower]);
  useLayoutEffect(() => follower.afterGrowing(), [follower, entries]);
  return box;
}

export function StoryLog({ entries, follower }: StoryLogProps) {
  const box = useFollowing(follower, entries);
  return (
    <div className="log" role="log" aria-label="Story" tabIndex={REACHED_BY_KEYBOARD} ref={box}>
      {entries ? (
        entries.map((entry) => <LogEntryView key={entry.key} entry={entry} />)
      ) : (
        <LogSkeleton />
      )}
    </div>
  );
}
