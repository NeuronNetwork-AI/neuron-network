import type { ValueStore } from "../state/ValueStore.ts";
import type { StoryState } from "./state/storyState.ts";

export function lineEnds(story: ValueStore<StoryState>) {
  return (hear: () => void): (() => void) => {
    let heard = story.state().totals.lines;
    return story.subscribe(() => {
      const { lines } = story.state().totals;
      if (lines > heard) hear();
      heard = lines;
    });
  };
}
