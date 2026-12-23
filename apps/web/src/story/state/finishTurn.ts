import type { End, Guest, Pass } from "../feed/events.ts";
import { silenced, withMember } from "./cast.ts";
import { withLine, withoutTurn } from "./log.ts";
import { counted } from "./numbers.ts";
import { afterReaderTurn } from "./readers.ts";
import type { StoryState, Totals } from "./storyState.ts";
import { goneWork } from "./writing.ts";

function unfinished(state: StoryState, n: number, body: string): StoryState {
  const told = withLine(state, n, (line) => ({ ...goneWork(line), phase: "passed", body }));
  return withoutTurn(told, n);
}

function readerDone(state: StoryState, guest: Guest, said: number | null): StoryState {
  const readers = afterReaderTurn(state.readers, guest, { isSpeaking: false, said });
  return { ...state, readers };
}

export function passed(state: StoryState, { n, who, guest }: Pass): StoryState {
  const told = unfinished(state, n, "Nothing to add this turn.");
  const next = guest ? readerDone(told, guest, null) : told;
  return { ...next, cast: silenced(next.cast, who) };
}

export function skipped(state: StoryState, n: number, who: string): StoryState {
  const told = unfinished(state, n, "This turn didn't finish. It's being written again.");
  return { ...told, cast: silenced(told.cast, who) };
}

function addedTo(totals: Totals, { tokens, firstSlot, lastSlot }: End): Totals {
  const slots = new Set(totals.slots);
  for (let slot = firstSlot; slot <= lastSlot; slot += 1) slots.add(slot);
  return { lines: totals.lines + 1, tokens: totals.tokens + tokens, slots };
}

export function statsLine({ lines, tokens, slots }: Totals): string {
  const chosen = `${counted(tokens)} word pieces chosen on chain`;
  return `${counted(lines)} lines · ${chosen} · ${counted(slots.size)} blocks`;
}

function finishedLine(state: StoryState, event: End): StoryState {
  const isLinked = state.status.mode === "live";
  return withLine(state, event.n, (line) => ({
    ...goneWork(line),
    phase: "done",
    body: line.isSpeech ? `"${event.line}"` : event.line,
    meta: { ...event, isLinked },
  }));
}

export function ended(state: StoryState, event: End): StoryState {
  if (!state.turns.has(event.n)) return state;
  const told = finishedLine(state, event);
  const { guest, who, tokens } = event;
  const next = guest ? readerDone(told, guest, guest.said) : told;
  const totals = addedTo(next.totals, event);
  const cast = withMember(next.cast, who, (member) => ({
    ...member,
    isSpeaking: false,
    lines: member.lines + 1,
    tokens: member.tokens + tokens,
  }));
  return { ...next, cast, totals, statsLine: statsLine(totals) };
}
