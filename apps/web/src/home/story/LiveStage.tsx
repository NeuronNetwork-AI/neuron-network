import { LiveLines } from "./LiveLines.tsx";
import type { LiveMark } from "./storyState.ts";
import { StoryThread } from "./StoryThread.tsx";
import { useStory } from "./useStory.ts";

const RESTING_NOTES: Record<LiveMark, string> = {
  recent: "Recent lines from the story.",
  live: "The model on chain writes every word they say, day and night.",
  reconnecting: "Reconnecting to the story.",
};

export function LiveStage() {
  const { lines, mark, note } = useStory();
  const isTelling = mark === "live" && note;
  return (
    <figure className="stage" id="live">
      <div className="stage__view">
        <LiveLines lines={lines} />
      </div>
      <StoryThread />
      <figcaption className="stage__note">
        <span>{isTelling ? note : RESTING_NOTES[mark]}</span>
        <a href="#neuron">Where it runs</a>
      </figcaption>
    </figure>
  );
}
