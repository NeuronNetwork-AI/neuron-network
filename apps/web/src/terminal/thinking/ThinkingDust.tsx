import { useEffect, useState } from "react";
import { DustCanvas } from "../../dust/DustCanvas.tsx";
import type { Desk } from "../desk/Desk.ts";
import { usePart } from "../view/useDesk.ts";
import { answerPhase } from "./answerPhase.ts";
import { SCENES, SCENES_AHEAD } from "./thinkingScenes.ts";

const FADED_AFTER_MS = 2000;
const FIRE_EVERY_MS = 300;

function firing(fire: () => void): () => void {
  const timer = setInterval(fire, FIRE_EVERY_MS);
  return () => clearInterval(timer);
}

function useFaded(isBusy: boolean): boolean {
  const [isFaded, setFaded] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setFaded(!isBusy), isBusy ? 0 : FADED_AFTER_MS);
    return () => clearTimeout(timer);
  }, [isBusy]);
  return isFaded && !isBusy;
}

export function ThinkingDust({ desk }: { readonly desk: Desk }) {
  const phase = usePart(desk, (state) => answerPhase(state.conversation));
  const isFaded = useFaded(phase !== "resting");
  return (
    <div className={`thinking-dust is-${phase}`}>
      <DustCanvas
        className="thinking-dust__canvas"
        first={SCENES.resting}
        scene={SCENES[phase]}
        soon={SCENES_AHEAD}
        share={0.6}
        isResting={isFaded}
        fireOn={firing}
      />
    </div>
  );
}
