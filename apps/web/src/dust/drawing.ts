import type { DustRenderer } from "./dustRenderer.ts";
import { fitCanvas } from "./gl/fitCanvas.ts";
import type { Moment, Standing } from "./moment.ts";
import { advanceMorph, headFor, HELD, isUnderway, resting } from "./morph.ts";
import type { Morph } from "./morph.ts";
import { createPulse } from "./pulse.ts";
import type { Scene } from "./scene.ts";

export type DrawingParts = {
  readonly canvas: HTMLCanvasElement;
  readonly first: Scene;
  readonly isStill: boolean;
};

const STILL_AT = 8;
const SHARPEST = 1.75;

function fitted(canvas: HTMLCanvasElement) {
  const pixelRatio = fitCanvas(canvas, Math.min(window.devicePixelRatio, SHARPEST));
  return { pixelRatio, frame: { width: canvas.clientWidth, height: canvas.clientHeight } };
}

type Clock = { readonly seconds: number; readonly pulse: number };

function momentOf(
  canvas: HTMLCanvasElement,
  store: DustRenderer["store"],
  morph: Morph<Scene>,
  { seconds, pulse }: Clock,
): Moment | null {
  const { pixelRatio, frame } = fitted(canvas);
  const standingOf = (scene: Scene): Standing | null => {
    const shape = store(scene.shape);
    return shape && { shape, lens: scene.lens(frame), turn: scene.turn(seconds) };
  };
  const from = morph.from === HELD ? HELD : standingOf(morph.from);
  const to = standingOf(morph.to) ?? (from === HELD ? null : from);
  return from && to && { from, to, mix: morph.mix, seconds, pulse, frame, pixelRatio };
}

export function createDrawing({ canvas, first, isStill }: DrawingParts, renderer: DustRenderer) {
  const pulse = createPulse();
  const { store } = renderer;
  let morph = resting(first);
  let seconds = isStill ? STILL_AT : 0;
  const momentAfter = (elapsed: number) =>
    momentOf(canvas, store, morph, { seconds, pulse: pulse.advance(elapsed) });
  const draw = (elapsed: number): void => {
    seconds += elapsed;
    if (isStill) morph = resting(morph.to);
    if (store(morph.to.shape)) morph = advanceMorph(morph, elapsed);
    const moment = momentAfter(elapsed);
    if (moment) renderer.draw(moment);
  };
  const prepare = (scene: Scene) => void store(scene.shape);
  const show = (scene: Scene): void => {
    prepare(scene);
    const moment = isUnderway(morph) && scene !== morph.to ? momentAfter(0) : null;
    if (moment) renderer.hold(moment);
    morph = headFor(morph, scene);
  };
  const settle = (): void => {
    if (!store(morph.to.shape)) return;
    morph = resting(morph.to);
    draw(0);
  };
  prepare(first);
  return { draw, show, settle, prepare, fire: pulse.fire };
}
