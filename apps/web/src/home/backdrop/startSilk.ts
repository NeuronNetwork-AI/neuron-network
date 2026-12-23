import type { Environment } from "../environment.ts";
import { keepPace } from "./pacing.ts";
import type { Pace } from "./pacing.ts";
import { createSilk } from "./silkPicture.ts";

const START_SECONDS = 14;
const CONTEXT: WebGLContextAttributes = {
  antialias: false,
  alpha: false,
  powerPreference: "low-power",
  preserveDrawingBuffer: false,
};

type SilkParts = {
  readonly canvas: HTMLCanvasElement;
  readonly environment: Environment;
  readonly isStill: boolean;
  readonly onUnavailable: () => void;
};

type Draw = ReturnType<typeof createSilk>;

function holdStill(draw: Draw, environment: Environment, stop: AbortSignal): void {
  let isQueued = false;
  const redraw = () => {
    if (isQueued) return;
    isQueued = true;
    environment.requestFrame(() => {
      isQueued = false;
      if (!stop.aborted) draw(START_SECONDS, 1);
    });
  };
  window.addEventListener("resize", redraw, { signal: stop });
  window.addEventListener("scroll", redraw, { passive: true, signal: stop });
}

function flow(draw: Draw, parts: SilkParts, stop: AbortController): void {
  const { canvas, environment } = parts;
  const pace: Pace = { quality: 1, slow: 0, last: 0 };
  const began = environment.now();
  let frame = 0;
  const loop = (now: number) => {
    frame = environment.requestFrame(loop);
    keepPace(pace, now);
    draw(START_SECONDS + (now - began) / 1000, pace.quality);
  };
  const run = () => {
    if (!frame && !document.hidden) frame = environment.requestFrame(loop);
  };
  const rest = () => {
    environment.cancelFrame(frame);
    frame = 0;
    pace.last = 0;
  };
  const lose = (event: Event) => {
    event.preventDefault();
    stop.abort();
    parts.onUnavailable();
  };
  const { signal } = stop;
  const onVisibility = () => (document.hidden ? rest() : run());
  document.addEventListener("visibilitychange", onVisibility, { signal });
  canvas.addEventListener("webglcontextlost", lose, { signal });
  signal.addEventListener("abort", rest);
  run();
}

export function startSilk(parts: SilkParts): () => void {
  const { canvas, environment, isStill } = parts;
  const stop = new AbortController();
  const gl = canvas.getContext("webgl2", CONTEXT);
  let draw: Draw | null = null;
  try {
    draw = gl && createSilk({ gl, canvas, stop: stop.signal });
  } catch {}
  if (!draw) {
    parts.onUnavailable();
    return () => stop.abort();
  }
  draw(START_SECONDS, 1);
  canvas.classList.add("is-ready");
  stop.signal.addEventListener("abort", () => canvas.classList.remove("is-ready"));
  if (isStill) holdStill(draw, environment, stop.signal);
  else flow(draw, parts, stop);
  return () => stop.abort();
}
