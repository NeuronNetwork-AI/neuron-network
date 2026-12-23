import type { Framing } from "./camera.ts";
import { createHud } from "./hud.ts";
import type { View } from "./pointer/anchor.ts";
import { createPointer } from "./pointer/followTarget.ts";
import { showMath, showPage, showSteps } from "./showWords.ts";
import { hudText, linesDrawn, MATH_STEP, stepOn } from "./words.ts";
import type { ZoomData } from "./zoomData.ts";
import { wordsIn } from "./zoomParts.ts";
import type { ZoomParts } from "./zoomParts.ts";

export type Told = {
  readonly now: number;
  readonly data: ZoomData;
  readonly view: View;
  readonly confirmed: number;
  readonly scrolled: number;
  readonly level: number;
  readonly drawnLevel: number;
  readonly framing: Framing;
  readonly isWide: boolean;
};

export function createZoomWords(parts: ZoomParts, stop: AbortSignal) {
  const words = wordsIn(parts.section);
  const hud = createHud(parts.hud, stop);
  const pointer = createPointer(parts, words);
  return (told: Told): boolean => {
    const { level, scrolled } = told;
    const visibilities = showSteps(words, level);
    const step = stepOn(level);
    hud(hudText(step, told.data, told.confirmed), step);
    pointer({
      now: told.now,
      view: told.view,
      step,
      level: told.drawnLevel,
      visibilities,
      lines: linesDrawn(scrolled),
    });
    showMath(parts, level, told.framing);
    showPage(parts.section, words, { scrolled, level, isWide: told.isWide });
    return step === MATH_STEP;
  };
}
