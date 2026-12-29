import { DustThread } from "../../dust/DustThread.tsx";
import { useStage } from "../page/stage.ts";
import { LiveLines } from "./LiveLines.tsx";
import type { LiveMark } from "./storyState.ts";
import { useStory } from "./useStory.ts";

const RESTING_NOTES: Record<LiveMark, string> = {
  recent: "Lines from earlier in the story.",
  live: "The model writes the characters' lines around the clock.",
  reconnecting: "Reconnecting to the story.",
};

export function LiveStage() {
  const { signals } = useStage();
  const { lines, mark, note } = useStory();
  const isTelling = mark === "live" && note;
  return (
    <figure className="stage" id="live">
      <div className="stage__view">
        <LiveLines lines={lines} />
      </div>
      <DustThread fireOn={signals.onFire} />
      <figcaption className="stage__note">
        <span>{isTelling ? note : RESTING_NOTES[mark]}</span>
        <a href="#neuron">Where it runs</a>
      </figcaption>
    </figure>
  );
}
