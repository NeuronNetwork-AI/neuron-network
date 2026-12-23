import type { CastChange, Chain, FeedEvent, Hello } from "../feed/events.ts";
import { greetedCast, likesNews, refreshedCast, retoldCast } from "./cast.ts";
import { ended, passed, skipped } from "./finishTurn.ts";
import { withIntro } from "./intro.ts";
import { withEntries } from "./log.ts";
import { note } from "./logEntries.ts";
import { chainNotes, chapterNote, helloNotes, modelLine } from "./notes.ts";
import { listedReaders } from "./readers.ts";
import { startTurn } from "./startTurn.ts";
import type { StoryState } from "./storyState.ts";
import type { Viewer } from "./turnEntries.ts";
import { working, written, writtenAgain } from "./writing.ts";

const UPDATING = "The characters are being updated. The story picks up again in about a minute.";

function greeted(state: StoryState, event: Hello): StoryState {
  const next = withIntro({
    ...state,
    cast: greetedCast(event.cast),
    readers: listedReaders(state.readers, event.readers),
    modelLine: modelLine(event.model, event.chain),
    takesPicks: event.takesPicks,
  });
  return withEntries(next, ...helloNotes(event));
}

export function refreshed(state: StoryState, { cast, model, chain }: Hello | Chain): StoryState {
  return withIntro({
    ...state,
    cast: refreshedCast(state.cast, cast),
    modelLine: modelLine(model, chain),
  });
}

type TurnEvent = Extract<FeedEvent, { readonly n: number }>;

function applyTurnEvent(state: StoryState, event: TurnEvent, viewer: Viewer): StoryState {
  switch (event.type) {
    case "turn":
      return startTurn(state, event, viewer);
    case "text":
      return written(state, event.n, event.text);
    case "retry":
      return writtenAgain(state, event.n);
    case "work":
      return working(state, event);
    case "pass":
      return passed(state, event);
    case "end":
      return ended(state, event);
    case "skip":
      return skipped(state, event.n, event.who);
  }
}

function retold(state: StoryState, changes: readonly CastChange[]): StoryState {
  const news = likesNews(state.cast, changes);
  const next = { ...state, cast: retoldCast(state.cast, changes) };
  return news ? withEntries(next, note(news)) : next;
}

export function applyEvent(state: StoryState, event: FeedEvent, viewer: Viewer): StoryState {
  if ("n" in event) return applyTurnEvent(state, event, viewer);
  switch (event.type) {
    case "hello":
      return greeted(state, event);
    case "readers":
      return withIntro({ ...state, readers: listedReaders(state.readers, event.readers) });
    case "cast":
      return retold(state, event.cast);
    case "chapter":
      return withEntries(state, chapterNote(event.chapter, event.opening));
    case "pause":
      return withEntries(state, note(UPDATING));
    case "chain":
      return withEntries(refreshed(state, event), ...chainNotes(event));
    case "other":
      return state;
  }
}
