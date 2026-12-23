import type { RoadmapStep } from "./roadmapStep.ts";
import { Step } from "./Step.tsx";
import type { StepState } from "./Step.tsx";

type StepListProps = {
  readonly steps: readonly RoadmapStep[];
  readonly state: StepState;
  readonly labelledBy?: string;
};

export function StepList({ steps, state, labelledBy }: StepListProps) {
  return (
    <ol className="rm__list" aria-labelledby={labelledBy}>
      {steps.map((step) => (
        <Step key={step.title} step={step} state={state} />
      ))}
    </ol>
  );
}
