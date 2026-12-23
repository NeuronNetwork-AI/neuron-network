import type { Scenario } from "../scenario.ts";
import { feedScenes } from "../stages/storyScenes.ts";
import { takingPartScenes } from "../stages/storyTakingPart.ts";

export const scenarios: readonly Scenario[] = [...feedScenes, ...takingPartScenes];
