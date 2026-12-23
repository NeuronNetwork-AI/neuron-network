export type StepLink = {
  readonly kind: "page" | "explorer";
  readonly href: string;
  readonly label: string;
};

export type RoadmapStep = {
  readonly title: string;
  readonly short: string;
  readonly story: readonly string[];
  readonly more?: StepLink;
  readonly when?: string;
};
