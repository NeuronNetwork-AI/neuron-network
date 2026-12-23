import { fitCanvas } from "../gl/fitCanvas.ts";
import { coastOrbit, framingFor } from "./camera.ts";
import { levelFor, scrolledThrough, stepSpring } from "./pacing.ts";
import type { ZoomData } from "./zoomData.ts";
import type { createLevels } from "./zoomFrame.ts";
import type { ZoomParts } from "./zoomParts.ts";
import type { ZoomState } from "./zoomState.ts";
import type { createZoomWords } from "./zoomWords.ts";

const WIDE_STAGE = "(min-width: 1000px) and (min-height: 700px)";
const LAST_DRAWN_LEVEL = 3.9999;

export type ZoomTools = {
  readonly parts: ZoomParts;
  readonly isDragging: () => boolean;
  readonly drawLevel: ReturnType<typeof createLevels>;
  readonly tell: ReturnType<typeof createZoomWords>;
};

function scrolled({ section, stage }: ZoomParts): number {
  const box = { top: section.getBoundingClientRect().top, height: section.offsetHeight };
  return scrolledThrough(box, stage.parentElement?.offsetHeight ?? 0);
}

function advance({ parts, isDragging }: ZoomTools, state: ZoomState, now: number) {
  const seconds = (now - (state.prev || now)) / 1000;
  if (!isDragging()) coastOrbit(state.orbit, seconds);
  fitCanvas(parts.canvas, window.devicePixelRatio);
  const progress = scrolled(parts);
  stepSpring(state.spring, levelFor(progress), Math.min(0.05, seconds));
  state.prev = now;
  return progress;
}

export function drawZoom(tools: ZoomTools, state: ZoomState, data: ZoomData, now: number): void {
  const { canvas } = tools.parts;
  const progress = advance(tools, state, now);
  const level = Math.min(state.spring.level, LAST_DRAWN_LEVEL);
  const isWide = matchMedia(WIDE_STAGE).matches;
  const framing = framingFor(isWide);
  const aspect = canvas.width / canvas.height;
  const { orbit, plateDim, pulse } = state;
  const moment = { now, aspect, framing, orbit, plateDim, calm: 0 };
  const drawn = tools.drawLevel(level, moment, pulse);
  const isMathOn = tools.tell({
    now,
    data,
    ...drawn,
    scrolled: progress,
    level: state.spring.level,
    drawnLevel: level,
    framing,
    isWide,
  });
  state.plateDim += ((isMathOn ? 0.25 : 1) - state.plateDim) * 0.08;
}
