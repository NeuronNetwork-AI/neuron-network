import type { LineEntry, NewEntry } from "./logEntries.ts";
import type { StoryState } from "./storyState.ts";

export function withEntries(state: StoryState, ...entries: readonly NewEntry[]): StoryState {
  const added = entries.map((entry, index) => ({ ...entry, key: state.nextKey + index }));
  return {
    ...state,
    log: [...(state.log ?? []), ...added],
    nextKey: state.nextKey + added.length,
  };
}

export function withLine(
  state: StoryState,
  n: number,
  change: (line: LineEntry) => LineEntry,
): StoryState {
  const key = state.turns.get(n);
  const log = state.log;
  if (key === undefined || !log) return state;
  return {
    ...state,
    log: log.map((entry) => (entry.kind === "line" && entry.key === key ? change(entry) : entry)),
  };
}

export function withoutTurn(state: StoryState, n: number): StoryState {
  const turns = new Map(state.turns);
  turns.delete(n);
  return { ...state, turns };
}
