import { capitalised } from "./numbers.ts";
import type { CastMember, Reader, StoryState } from "./storyState.ts";

function guestsPhrase(readers: readonly Reader[]): readonly string[] {
  if (readers.length === 0) return [];
  return [readers.length === 1 ? "a reader's character" : `${readers.length} readers' characters`];
}

function joined(names: readonly string[]): string {
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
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
