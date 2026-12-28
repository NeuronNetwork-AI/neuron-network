import { useMemo } from "react";
import { DustCanvas } from "../../dust/DustCanvas.tsx";
import { useStage } from "../page/stage.ts";
import { Hero } from "./Hero.tsx";
import { HowItWorks } from "./HowItWorks.tsx";
import { HERO_NEURON, SCATTERED, stepScenes } from "./openingScenes.ts";
import { STEPS } from "./steps.ts";
import { useHasScrolled } from "./useHasScrolled.ts";
import { useMathSample } from "./useMathSample.ts";
import { useModelPicture } from "./useModelPicture.ts";
import { HERO, usePlace } from "./usePlace.ts";

export function Opening() {
  const { environment, signals } = useStage();
  const math = useMathSample(environment.load);
  const model = useModelPicture(useHasScrolled());
  const scenes = useMemo(() => stepScenes(model, math), [model, math]);
  const { place, watchers } = usePlace(STEPS.length);
  return (
    <div className="opening">
      <div className="opening__sky">
        <DustCanvas
          className="opening__dust"
          first={SCATTERED}
          scene={scenes[place ?? HERO] ?? HERO_NEURON}
          soon={scenes}
          fireOn={signals.onFire}
        />
      </div>
      <Hero isPassed={place !== null && place !== HERO} />
      <HowItWorks math={math} current={place} watchers={watchers} />
    </div>
  );
}
