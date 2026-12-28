import { DustCanvas } from "../../dust/DustCanvas.tsx";
import { BEFORE_ALL } from "../../page/usePlace.ts";
import { GOAL, STAGE_SCENES } from "./roadScenes.ts";

export function RoadDust({ place }: { readonly place: number | null }) {
  return (
    <div className="rm__sky">
      <DustCanvas
        className="rm__dust"
        first={GOAL}
        scene={STAGE_SCENES[place ?? BEFORE_ALL] ?? GOAL}
        soon={STAGE_SCENES}
      />
    </div>
  );
}
