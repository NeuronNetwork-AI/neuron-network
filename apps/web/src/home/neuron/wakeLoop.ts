import type { Environment } from "../environment.ts";

type Watched = {
  readonly canvas: Element;
  readonly wake: () => void;
  readonly restart: () => void;
  readonly setOnScreen: (isOnScreen: boolean) => void;
};

function watchCanvas({ canvas, wake, restart, setOnScreen }: Watched, stop: AbortSignal): void {
  document.addEventListener("visibilitychange", restart, { signal: stop });
  if ("ResizeObserver" in window) {
    const sizes = new ResizeObserver(wake);
    sizes.observe(canvas);
    stop.addEventListener("abort", () => sizes.disconnect());
  }
  if (!("IntersectionObserver" in window)) return;
  const seen = new IntersectionObserver(([entry]) => {
    setOnScreen(Boolean(entry?.isIntersecting));
    restart();
  });
  seen.observe(canvas);
  stop.addEventListener("abort", () => seen.disconnect());
}

export function createLoop(
  environment: Environment,
  draw: (now: number) => void,
  stop: AbortSignal,
) {
  let frame = 0;
  let isOnScreen = true;
  const wake = (): void => {
    if (frame || !isOnScreen || document.hidden || stop.aborted) return;
    frame = environment.requestFrame((now) => {
      frame = 0;
      if (isOnScreen) draw(now);
    });
  };
  const setOnScreen = (next: boolean) => (isOnScreen = next);
  const watch = (canvas: Element, restart: () => void): void =>
    watchCanvas({ canvas, wake, restart, setOnScreen }, stop);
  stop.addEventListener("abort", () => environment.cancelFrame(frame));
  return { wake, watch };
}
