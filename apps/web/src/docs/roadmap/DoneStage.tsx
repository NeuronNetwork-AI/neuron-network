import { LATER_STEPS } from "./laterSteps.ts";
import { MILESTONE_STEPS } from "./milestoneSteps.ts";
import type { RoadmapStep } from "./roadmapStep.ts";
import { DONE, LATER_TRACK, MILESTONE_TRACK } from "./sections.ts";
import { Stage } from "./Stage.tsx";
import { StepList } from "./StepList.tsx";

type TrackProps = {
  readonly track: { readonly id: string; readonly label: string; readonly className: string };
  readonly steps: readonly RoadmapStep[];
};

function Track({ track: { id, label, className }, steps }: TrackProps) {
  return (
    <>
      <p className={className} id={id}>
        {label}
      </p>
      <StepList steps={steps} state="done" labelledBy={id} />
    </>
  );
}

export function DoneStage() {
  return (
    <Stage stage={DONE}>
      <Track track={MILESTONE_TRACK} steps={MILESTONE_STEPS} />
      <Track track={LATER_TRACK} steps={LATER_STEPS} />
    </Stage>
  );
}
