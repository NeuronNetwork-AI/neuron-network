import type { Turn } from "../feed/events.ts";
import { withMember } from "./cast.ts";
import { withEntries } from "./log.ts";
import { afterReaderTurn } from "./readers.ts";
import type { StoryState } from "./storyState.ts";
import { arrivalEntry, askerEntry, isReaderSpeaking, lineEntry } from "./turnEntries.ts";
import type { Viewer } from "./turnEntries.ts";

function withPreface(state: StoryState, turn: Turn, viewer: Viewer): StoryState {
  const { ask, guest } = turn;
  const asked = ask ? [askerEntry(turn, ask, state.cast, viewer)] : [];
  const arrived = guest?.isArriving ? [arrivalEntry(guest, viewer)] : [];
  return withEntries(state, ...asked, ...arrived);
}

export function startTurn(state: StoryState, turn: Turn, viewer: Viewer): StoryState {
  const prefaced = withPreface(state, turn, viewer);
  const told = withEntries(prefaced, lineEntry(turn, prefaced.cast, viewer.isNew));
  const { guest } = turn;
  return {
    ...told,
    turns: new Map(told.turns).set(turn.n, prefaced.nextKey),
    readers:
      guest && isReaderSpeaking(turn)
        ? afterReaderTurn(told.readers, guest, { isSpeaking: true, said: null })
        : told.readers,
    cast: withMember(told.cast, turn.who, (member) => ({ ...member, isSpeaking: true })),
  };
}
