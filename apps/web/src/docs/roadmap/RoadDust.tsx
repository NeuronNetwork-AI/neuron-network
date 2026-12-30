import { useMemo } from "react";
import { DustCanvas } from "../../dust/DustCanvas.tsx";
import { BEFORE_ALL } from "../../page/usePlace.ts";
import { GOAL, ROAD_SCENES } from "./roadScenes.ts";

const SHARE_OF_THE_GRAINS = 0.7;

export function RoadDust({ place }: { readonly place: number | null }) {
  const at = place ?? BEFORE_ALL;
  const neighbours = useMemo(
    () => [at + 1, at - 1].flatMap((step) => ROAD_SCENES[step] ?? []),
    [at],
  );
  return (
    <div className="rm__sky">
      <DustCanvas
        className="rm__dust"
        first={GOAL}
        scene={ROAD_SCENES[at] ?? GOAL}
        soon={neighbours}
        share={SHARE_OF_THE_GRAINS}
      />
    </div>
  );
}
