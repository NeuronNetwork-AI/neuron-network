import path from "node:path";
import type { Page } from "playwright-core";
import { OLD_SITE } from "../../build/places.ts";

const FRAME_MS = 16;
const POINTS = path.join(OLD_SITE, "brand/neuron-points.bin");

declare global {
  interface Window {
    stepFrames(count: number, frameMs: number): void;
  }
}

function seededRandom(): void {
  let seed = 1;
  Math.random = () => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed / 2_147_483_647;
  };
  const real = Reflect.get(HTMLCanvasElement.prototype, "getContext");
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
    value(this: HTMLCanvasElement, kind: string, options?: object) {
      if (kind === "webgl2") seed = 1;
      return Reflect.apply(real, this, [kind, options]);
    },
  });
}

function frozenWhenStill(): void {
  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const real = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (draw) => real(() => draw(1_000));
  performance.now = () => 1_000;
}

function handStepped(): void {
  let now = 1_000;
  let asked = 0;
  const waiting = new Map<number, (at: number) => void>();
  window.requestAnimationFrame = (draw) => {
    asked += 1;
    waiting.set(asked, draw);
    return asked;
  };
  window.cancelAnimationFrame = (frame) => void waiting.delete(frame);
  performance.now = () => now;
  window.stepFrames = (count, frameMs) => {
    for (let i = 0; i < count; i += 1) {
      now += frameMs;
      const due = [...waiting.values()];
      waiting.clear();
      due.forEach((draw) => draw(now));
    }
  };
}

export async function steady(page: Page): Promise<void> {
  await page.route("**/brand/neuron-points.bin", (route) => route.fulfill({ path: POINTS }));
  await page.addInitScript(seededRandom);
  await page.addInitScript(frozenWhenStill);
}

export async function moving(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(handStepped);
}

async function step(page: Page, milliseconds: number): Promise<void> {
  const frames = Math.round(milliseconds / FRAME_MS);
  await page.evaluate(([count, frameMs]) => window.stepFrames(count, frameMs), [
    frames,
    FRAME_MS,
  ] as const);
  await page.waitForTimeout(300);
}

async function loaded(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(2_500);
}

export function after(milliseconds: number) {
  return async (page: Page): Promise<void> => {
    await loaded(page);
    await step(page, milliseconds);
  };
}

export function scrolledThrough(share: number) {
  return async (page: Page): Promise<void> => {
    await loaded(page);
    await step(page, 48);
    await page.evaluate((through) => {
      const section = document.querySelector<HTMLElement>("#top");
      const pin = document.querySelector<HTMLElement>(".zoom__pin");
      if (!section || !pin) return;
      const travel = section.offsetHeight - pin.offsetHeight;
      const top = section.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({ top: top - 64 + through * travel, behavior: "instant" });
    }, share);
    await loaded(page);
    await step(page, 6_000);
  };
}
