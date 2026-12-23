import type { Environment } from "../environment.ts";
import { createPointsDownload } from "../points/pointsDownload.ts";
import type { PointsDownload } from "../points/pointsDownload.ts";
import { createSignals } from "../signals.ts";
import { ValueStore } from "../../state/ValueStore.ts";
import { BELOW_TABLET } from "../../page/screens.ts";
import { UNHEARD } from "../story/storyState.ts";
import type { Stage } from "./stage.ts";

export function createStage(environment: Environment): Stage {
  let download: PointsDownload | undefined;
  return {
    environment,
    signals: createSignals(),
    story: new ValueStore(UNHEARD),
    download: () => {
      download ??= createPointsDownload({
        load: environment.load,
        isSmall: matchMedia(BELOW_TABLET).matches,
      });
      return download;
    },
  };
}
