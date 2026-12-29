import { ValueStore } from "../../state/ValueStore.ts";
import type { Environment } from "../environment.ts";
import { createSignals } from "../signals.ts";
import { UNHEARD } from "../story/storyState.ts";
import type { Stage } from "./stage.ts";

export function createStage(environment: Environment): Stage {
  return { environment, signals: createSignals(), story: new ValueStore(UNHEARD) };
}
