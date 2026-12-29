import { useSyncExternalStore } from "react";
import { useStage } from "../page/stage.ts";
import { UNHEARD } from "./storyState.ts";
import type { StoryState } from "./storyState.ts";

export function useStory(): StoryState {
  const { story } = useStage();
  return useSyncExternalStore(story.subscribe, story.state, () => UNHEARD);
}
