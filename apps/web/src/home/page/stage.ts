import { createContext, useContext } from "react";
import type { Environment } from "../environment.ts";
import type { PointsDownload } from "../points/pointsDownload.ts";
import type { Signals } from "../signals.ts";
import type { ValueStore } from "../../state/ValueStore.ts";
import type { StoryState } from "../story/storyState.ts";

export type Stage = {
  readonly environment: Environment;
  readonly signals: Signals;
  readonly story: ValueStore<StoryState>;
  readonly download: () => PointsDownload;
};

export const StageContext = createContext<Stage | null>(null);

export function useStage(): Stage {
  const stage = useContext(StageContext);
  if (!stage) throw new Error("this drawing is outside the homepage");
  return stage;
}
