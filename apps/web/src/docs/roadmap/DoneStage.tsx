import { LATER_STEPS } from "./laterSteps.ts";
import { MILESTONE_STEPS } from "./milestoneSteps.ts";
import type { RoadmapStep } from "./roadmapStep.ts";
import type { Watcher } from "../../page/usePlace.ts";
import { DONE, LATER_TRACK, MILESTONE_TRACK } from "./sections.ts";
import { Stage } from "./Stage.tsx";
import { StepList } from "./StepList.tsx";

type TrackProps = {
  readonly track: { readonly id: string; readonly label: string };
  readonly steps: readonly RoadmapStep[];
};

function Track({ track: { id, label }, steps }: TrackProps) {
  return (
    <>
      <p className="rm__track caption" id={id}>
        {label}
      </p>
      <StepList steps={steps} labelledBy={id} />
    </>
  );
}

export function DoneStage({ watcher }: { readonly watcher: Watcher | undefined }) {
  return (
    <Stage stage={DONE} watcher={watcher}>
      <Track track={MILESTONE_TRACK} steps={MILESTONE_STEPS} />
      <Track track={LATER_TRACK} steps={LATER_STEPS} />
    </Stage>
  );
}
