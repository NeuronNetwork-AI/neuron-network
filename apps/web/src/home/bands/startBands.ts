import type { Environment } from "../environment.ts";
import type { Signals } from "../signals.ts";
import { followScroll } from "./bandMotion.ts";
import type { Scroll } from "./bandMotion.ts";
import { createLiveBand } from "./liveBand.ts";
import { createStaticBand } from "./staticBand.ts";

export type Band = {
  readonly view: HTMLElement;
  readonly track: HTMLElement;
  readonly measure: () => void;
  readonly move: (seconds: number, scroll: Scroll) => number;
  readonly restore: () => void;
};

type BandParts = {
  readonly environment: Environment;
  readonly signals: Signals;
  readonly isStill: boolean;
};

function watchOnScreen(bands: readonly Band[], stop: AbortSignal): ReadonlySet<Element> {
  const onScreen = new Set<Element>();
  const seen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) onScreen.add(target);
      else onScreen.delete(target);
    }
  });
  bands.forEach((band) => seen.observe(band.view));
  stop.addEventListener("abort", () => seen.disconnect());
  return onScreen;
}

function slide(bands: readonly Band[], environment: Environment, stop: AbortSignal): void {
  const onScreen = watchOnScreen(bands, stop);
  const measure = () => bands.forEach((band) => band.measure());
  window.addEventListener("resize", measure, { signal: stop });
  const scroll: Scroll = { eased: window.scrollY, last: window.scrollY, speed: 0 };
  let last = 0;
  let frame = 0;
  const tick = (now: number) => {
    frame = environment.requestFrame(tick);
    const seconds = last ? Math.min(now - last, 50) / 1000 : 0;
    last = now;
    if (!seconds) return;
    followScroll(scroll, window.scrollY, seconds);
    for (const band of bands) {
      if (!onScreen.has(band.view) || document.hidden) continue;
      band.track.style.transform = `translate3d(${band.move(seconds, scroll).toFixed(2)}px, 0, 0)`;
    }
  };
  frame = environment.requestFrame(tick);
  stop.addEventListener("abort", () => environment.cancelFrame(frame));
}

export function startBands({ environment, signals, isStill }: BandParts): () => void {
  const stop = new AbortController();
  const statics = [...document.querySelectorAll<HTMLElement>("[data-marquee]")];
  const live = document.querySelector<HTMLElement>("[data-marquee-live]");
  const bands = [
    ...statics.map((view) => createStaticBand(view)),
    live && createLiveBand(live, signals),
  ].filter((band) => band !== null);
  const canSlide = !isStill && typeof IntersectionObserver !== "undefined";
  if (canSlide && bands.length) slide(bands, environment, stop.signal);
  return () => {
    stop.abort();
    bands.forEach((band) => band.restore());
  };
}
