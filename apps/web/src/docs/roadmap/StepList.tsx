import type { RoadmapStep, WatcherOf } from "./roadmapStep.ts";
import { Step } from "./Step.tsx";

type StepListProps = {
  readonly steps: readonly RoadmapStep[];
  readonly watcherOf: WatcherOf;
  readonly labelledBy?: string;
};

export function StepList({ steps, watcherOf, labelledBy }: StepListProps) {
  return (
    <ol className="rm__list" aria-labelledby={labelledBy}>
      {steps.map((step) => (
        <Step key={step.title} step={step} watcher={watcherOf(step)} />
      ))}
    </ol>
  );
}
