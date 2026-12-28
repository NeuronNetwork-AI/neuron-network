import { capitalised, joined } from "./numbers.ts";
import type { CastMember, Reader, StoryState } from "./storyState.ts";

function guestsPhrase(readers: readonly Reader[]): readonly string[] {
  if (readers.length === 0) return [];
  return [readers.length === 1 ? "a reader's character" : `${readers.length} readers' characters`];
}

export function introNames(cast: readonly CastMember[], readers: readonly Reader[]): string | null {
  const names = cast
    .filter((member) => member.id !== "narrator")
    .map((member) => capitalised(member.handle));
  if (names.length === 0) return null;
  const narrator = names.length < cast.length ? ["a narrator"] : [];
  return joined([...names, ...narrator, ...guestsPhrase(readers)]);
}

export function withIntro(state: StoryState): StoryState {
  const names = introNames(state.cast ?? [], state.readers);
  return names === null ? state : { ...state, introNames: names };
}
