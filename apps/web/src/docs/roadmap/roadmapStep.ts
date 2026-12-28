import type { IconName } from "../../dust/shapes/icons/icons.ts";
import type { Watcher } from "../../page/usePlace.ts";

export type StepLink = {
  readonly kind: "page" | "explorer";
  readonly href: string;
  readonly label: string;
};

export type RoadmapStep = {
  readonly title: string;
  readonly icon: IconName;
  readonly short: string;
  readonly story: readonly string[];
  readonly more?: StepLink;
  readonly when?: string;
};

export type WatcherOf = (step: RoadmapStep) => Watcher | undefined;
