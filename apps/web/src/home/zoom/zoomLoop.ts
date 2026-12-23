import { followDrag } from "./drag.ts";
import type { ZoomDrawing } from "./startZoom.ts";
import type { ZoomData } from "./zoomData.ts";
import { createLevels } from "./zoomFrame.ts";
import type { ZoomRenderer } from "./zoomRenderer.ts";
import { createZoomState } from "./zoomState.ts";
import type { ZoomState } from "./zoomState.ts";
import { drawZoom } from "./zoomTick.ts";
import type { ZoomTools } from "./zoomTick.ts";
import { createZoomWords } from "./zoomWords.ts";

const TOO_SOON_MS = 1600;

type Loop = {
  readonly drawing: ZoomDrawing;
  readonly tools: ZoomTools;
  readonly state: ZoomState;
};

function createRun({ drawing, tools, state }: Loop) {
  const { environment } = drawing;
  function render(now: number): void {
    state.frame = 0;
    const isBehind = document.documentElement.classList.contains("intro-on");
    if (!state.isOnScreen || !state.data || isBehind) return;
    drawZoom(tools, state, state.data, now);
    state.frame = environment.requestFrame(render);
  }
  return () => {
    if (!state.isOnScreen || state.frame) return;
    state.prev = 0;
    state.frame = environment.requestFrame(render);
  };
}

function watch({ drawing, state }: Loop, resume: () => void, stop: AbortSignal): void {
  const seen = new IntersectionObserver(
    ([entry]) => {
      state.isOnScreen = Boolean(entry?.isIntersecting);
      resume();
    },
    { rootMargin: "200px 0px" },
  );
  seen.observe(drawing.parts.section);
  stop.addEventListener("abort", () => seen.disconnect());
}

function listen({ drawing, state }: Loop, resume: () => void, stop: AbortSignal): void {
  const { environment, signals } = drawing;
  const unhear = signals.onFire(() => {
    const now = environment.now();
    if (now - state.pulse.start <= TOO_SOON_MS) return;
    state.pulse.start = now;
    state.pulse.lastFire = now;
  });
  const unwait = signals.onIntroLeave(() => {
    state.pulse.assembleStart = 0;
    resume();
  });
  stop.addEventListener("abort", () => {
    unhear();
    unwait();
    environment.cancelFrame(state.frame);
  });
}

export function createZoomLoop(drawing: ZoomDrawing, renderer: ZoomRenderer, stop: AbortSignal) {
  const { parts, environment } = drawing;
  const state = createZoomState();
  const tools = {
    parts,
    isDragging: followDrag(parts.canvas, state.orbit, environment.now, stop),
    drawLevel: createLevels(renderer, drawing.download),
    tell: createZoomWords(parts, stop),
  };
  const loop = { drawing, tools, state };
  const resume = createRun(loop);
  listen(loop, resume, stop);

  return {
    show: (next: ZoomData) => {
      state.data = next;
      watch(loop, resume, stop);
    },
  };
}
