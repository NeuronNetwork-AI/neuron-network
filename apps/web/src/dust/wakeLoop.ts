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

export function createLoop(draw: (now: number) => void, stop: AbortSignal) {
  let frame = 0;
  let isOnScreen = true;
  let isResting = false;
  const wake = (): void => {
    const isUnseen = !isOnScreen || isResting || document.hidden;
    if (frame || isUnseen || stop.aborted) return;
    frame = requestAnimationFrame((now) => {
      frame = 0;
      if (isOnScreen) draw(now);
    });
  };
  const setOnScreen = (next: boolean) => (isOnScreen = next);
  const watch = (canvas: Element, restart: () => void): void =>
    watchCanvas({ canvas, wake, restart, setOnScreen }, stop);
  stop.addEventListener("abort", () => cancelAnimationFrame(frame));
  const rest = (next: boolean): void => {
    isResting = next;
    wake();
  };
  return { wake, watch, rest, isOnScreen: () => isOnScreen };
}
