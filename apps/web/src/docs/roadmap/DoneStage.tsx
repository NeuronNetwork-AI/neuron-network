import { LATER_STEPS } from "./laterSteps.ts";
import { MILESTONE_STEPS } from "./milestoneSteps.ts";
import type { RoadmapStep, WatcherOf } from "./roadmapStep.ts";
import { DONE, LATER_TRACK, MILESTONE_TRACK } from "./sections.ts";
import { Stage } from "./Stage.tsx";
import { StepList } from "./StepList.tsx";

type TrackProps = {
  readonly track: { readonly id: string; readonly label: string };
  readonly steps: readonly RoadmapStep[];
  readonly watcherOf: WatcherOf;
};

function Track({ track: { id, label }, steps, watcherOf }: TrackProps) {
  return (
    <>
      <p className="rm__track caption" id={id}>
        {label}
      </p>
      <StepList steps={steps} watcherOf={watcherOf} labelledBy={id} />
    </>
  );
}

export function DoneStage({ watcherOf }: { readonly watcherOf: WatcherOf }) {
  return (
    <Stage stage={DONE}>
      <Track track={MILESTONE_TRACK} steps={MILESTONE_STEPS} watcherOf={watcherOf} />
      <Track track={LATER_TRACK} steps={LATER_STEPS} watcherOf={watcherOf} />
    </Stage>
  );
}
