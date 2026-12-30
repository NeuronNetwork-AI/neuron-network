import type { FeedEvent } from "./feedEvent.ts";
import { cutLine } from "./cut.ts";
import type { StoryLine, StoryState, Writing } from "./storyState.ts";

const KEPT_LINES = 8;

type TurnStart = Extract<FeedEvent, { type: "turn" }>;

export function speakerOf(state: StoryState, who: string, name: string, kind: string) {
  const member = state.cast.get(who);
  const isStory = kind === "narration" || who === "narrator";
  return {
    tone: isStory ? "is-story" : `c-${member?.color || "dim"}`,
    name: isStory ? "Narrator" : name || member?.name || who,
  };
}

export function startTurn(state: StoryState, turn: TurnStart, isNew: boolean): StoryState {
  const key = state.nextKey;
  const speaker = speakerOf(state, turn.who, turn.name, turn.kind);
  const line = { key, ...speaker, text: "", isNew, isWriting: true };
  const writing = new Map(state.writing).set(turn.n, { key, raw: "", kind: turn.kind });
  const lines = [...(state.lines ?? []), line].slice(-KEPT_LINES);
  return { ...state, lines, writing, nextKey: key + 1 };
}

export function changeLine(
  state: StoryState,
  key: number,
  change: Partial<StoryLine>,
): readonly StoryLine[] | null {
  return state.lines?.map((line) => (line.key === key ? { ...line, ...change } : line)) ?? null;
}

export function retype(state: StoryState, n: number, raw: (held: Writing) => string): StoryState {
  const held = state.writing.get(n);
  if (!held) return state;
  const next = { ...held, raw: raw(held) };
  return {
    ...state,
    writing: new Map(state.writing).set(n, next),
    lines: changeLine(state, held.key, { text: cutLine(next.raw, next.kind) }),
  };
}

export function withoutTurn(state: StoryState, n: number): ReadonlyMap<number, Writing> {
  const writing = new Map(state.writing);
  writing.delete(n);
  return writing;
}

export function dropTurn(state: StoryState, n: number): StoryState {
  const held = state.writing.get(n);
  if (!held) return state;
  const lines = state.lines?.filter((line) => line.key !== held.key) ?? null;
  return { ...state, lines, writing: withoutTurn(state, n) };
}
