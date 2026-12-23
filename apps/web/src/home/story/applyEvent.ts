import type { BandLine } from "../signals.ts";
import { grouped, lastWord } from "./cut.ts";
import type { CastMember, FeedEvent } from "./feedEvent.ts";
import type { StoryState } from "./storyState.ts";
import { changeLine, dropTurn, retype, speakerOf, startTurn, withoutTurn } from "./turns.ts";

export type Moment = { readonly isSettled: boolean; readonly isStill: boolean };

export type Told = {
  readonly state: StoryState;
  readonly band?: BandLine;
  readonly fired?: { readonly word: string | null };
};

type Hello = Extract<FeedEvent, { type: "hello" }>;
type End = Extract<FeedEvent, { type: "end" }>;

function withCast(cast: ReadonlyMap<string, CastMember>, members: readonly CastMember[]) {
  return new Map([...cast, ...members.map((member) => [member.id, member] as const)]);
}

function greet(state: StoryState, hello: Hello): StoryState {
  const cast = withCast(state.cast, hello.cast);
  const isSameRun = state.run !== null && hello.run === state.run.id;
  if (isSameRun && hello.isResumed) return { ...state, cast };
  const cleared = state.run === null ? {} : { lines: [], writing: new Map() };
  return { ...state, ...cleared, cast, run: { id: hello.run } };
}

function started(state: StoryState): StoryState {
  return state.isStarted ? state : { ...state, isStarted: true, lines: [], pill: "live" };
}

function finish(state: StoryState, end: End, moment: Moment): Told {
  const held = state.writing.get(end.n);
  if (!held) return { state };
  const text = held.kind === "speech" ? `"${end.line}"` : end.line;
  const { slots } = end;
  const note =
    moment.isSettled && slots
      ? `Line ${grouped(end.n)}, written in blocks ${grouped(slots[0])} to ${grouped(slots[1])}.`
      : state.note;
  const next = {
    ...state,
    lines: changeLine(state, held.key, { text, isWriting: false }),
    writing: withoutTurn(state, end.n),
    latestLine: end.n,
    note,
  };
  const band = { ...speakerOf(state, end.who, end.name, held.kind), text };
  const fired = moment.isSettled ? { word: lastWord(end.line) } : undefined;
  return { state: next, band, ...(fired && { fired }) };
}

export function applyEvent(state: StoryState, event: FeedEvent, moment: Moment): Told {
  switch (event.type) {
    case "hello":
      return { state: greet(state, event) };
    case "turn": {
      const isNew = moment.isSettled && !moment.isStill;
      return { state: startTurn(started(state), event, isNew) };
    }
    case "text":
      return { state: retype(state, event.n, (held) => held.raw + event.text) };
    case "retry":
      return { state: retype(state, event.n, () => "") };
    case "drop":
      return { state: dropTurn(state, event.n) };
    case "end":
      return finish(started(state), event, moment);
    case "other":
      return { state };
  }
}
