import { fitCanvas } from "./gl/fitCanvas.ts";
import { openGl } from "./gl/openGl.ts";
import { createDustRenderer } from "./dustRenderer.ts";
import type { DustRenderer, Standing } from "./dustRenderer.ts";
import type { StoredShape } from "./shapeStore.ts";
import { advanceMorph, headFor, resting } from "./morph.ts";
import type { Morph } from "./morph.ts";
import { createPulse } from "./pulse.ts";
import type { FrameSize, Scene } from "./scene.ts";
import { createLoop } from "./wakeLoop.ts";

export type DustParts = {
  readonly canvas: HTMLCanvasElement;
  readonly first: Scene;
  readonly grains: number;
  readonly isStill: boolean;
};

export type Dust = {
  readonly show: (scene: Scene) => void;
  readonly prepare: (scene: Scene) => void;
  readonly fire: () => void;
  readonly rest: (isResting: boolean) => void;
  readonly stop: () => void;
};

type Stored = { readonly from: StoredShape; readonly to: StoredShape | null };

const LONGEST_STEP = 0.05;
const STILL_AT = 8;
const SHARPEST = 1.75;

function fitted(canvas: HTMLCanvasElement) {
  const pixelRatio = fitCanvas(canvas, Math.min(window.devicePixelRatio, SHARPEST));
  return { pixelRatio, frame: { width: canvas.clientWidth, height: canvas.clientHeight } };
}

function standingOf(shape: StoredShape, scene: Scene, size: FrameSize, seconds: number): Standing {
  return { shape, lens: scene.lens(size), turn: scene.turn(seconds) };
}

function momentOf(canvas: HTMLCanvasElement, morph: Morph<Scene>, stored: Stored, seconds: number) {
  const { pixelRatio, frame } = fitted(canvas);
  const from = standingOf(stored.from, morph.from, frame, seconds);
  const to = stored.to ? standingOf(stored.to, morph.to, frame, seconds) : from;
  return { from, to, mix: morph.mix, seconds, frame, pixelRatio };
}

function createDrawing({ canvas, first, isStill }: DustParts, renderer: DustRenderer) {
  const pulse = createPulse();
  const { store } = renderer;
  let morph = resting(first);
  let seconds = isStill ? STILL_AT : 0;
  const draw = (elapsed: number): void => {
    seconds += elapsed;
    if (isStill) morph = resting(morph.waiting ?? morph.to);
    const [from, to] = [store(morph.from.shape), store(morph.to.shape)];
    if (!from) return;
    if (to) morph = advanceMorph(morph, elapsed);
    renderer.draw({
      ...momentOf(canvas, morph, { from, to }, seconds),
      pulse: pulse.advance(elapsed),
    });
  };
  const prepare = (scene: Scene) => void store(scene.shape);
  const show = (scene: Scene): void => {
    prepare(scene);
    morph = headFor(morph, scene);
  };
  prepare(first);
  return { draw, show, prepare, fire: pulse.fire };
}

export function startDust(parts: DustParts): Dust | null {
  const { canvas, grains, isStill } = parts;
  const gl = openGl(canvas);
  if (!gl) return null;
  const stop = new AbortController();
  const onArrival = (): void => loop.wake();
  const renderer = createDustRenderer(gl, { count: grains, stop: stop.signal, onArrival });
  const drawing = createDrawing(parts, renderer);
  let before = 0;
  const loop = createLoop((now) => {
    drawing.draw(before ? Math.min((now - before) / 1000, LONGEST_STEP) : 0);
    before = now;
    if (!isStill) loop.wake();
  }, stop.signal);
  loop.watch(canvas, () => {
    before = 0;
    loop.wake();
  });
  loop.wake();
  return {
    show: (scene) => {
      drawing.show(scene);
      loop.wake();
    },
    prepare: drawing.prepare,
    fire: drawing.fire,
    rest: loop.rest,
    stop: () => stop.abort(),
  };
}
