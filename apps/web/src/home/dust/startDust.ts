import type { Environment } from "../environment.ts";
import { fitCanvas } from "../gl/fitCanvas.ts";
import { createDustRenderer } from "./dustRenderer.ts";
import type { DustRenderer, Standing } from "./dustRenderer.ts";
import { advanceMorph, headFor, resting } from "./morph.ts";
import { createPulse } from "./pulse.ts";
import type { FrameSize, Scene } from "./scene.ts";
import { createLoop } from "./wakeLoop.ts";

export type DustParts = {
  readonly canvas: HTMLCanvasElement;
  readonly environment: Environment;
  readonly first: Scene;
  readonly grains: number;
  readonly isStill: boolean;
};

export type Dust = {
  readonly show: (scene: Scene) => void;
  readonly prepare: (scene: Scene) => void;
  readonly fire: () => void;
  readonly stop: () => void;
};

const LONGEST_STEP = 0.05;
const STILL_AT = 8;

function standingOf(renderer: DustRenderer, scene: Scene, size: FrameSize, seconds: number) {
  const standing: Standing = {
    shape: renderer.store(scene.make),
    lens: scene.lens(size),
    turn: scene.turn(seconds),
  };
  return standing;
}

function createDrawing(parts: DustParts, renderer: DustRenderer) {
  const { canvas, first, isStill } = parts;
  const pulse = createPulse();
  let morph = resting(first);
  let seconds = isStill ? STILL_AT : 0;
  const draw = (elapsed: number): void => {
    seconds += elapsed;
    morph = isStill ? resting(morph.waiting ?? morph.to) : advanceMorph(morph, elapsed);
    const pixelRatio = fitCanvas(canvas, Math.min(window.devicePixelRatio, 1.75));
    const frame = { width: canvas.clientWidth, height: canvas.clientHeight };
    renderer.draw({
      from: standingOf(renderer, morph.from, frame, seconds),
      to: standingOf(renderer, morph.to, frame, seconds),
      mix: morph.mix,
      seconds,
      pulse: pulse.advance(elapsed),
      frame,
      pixelRatio,
    });
  };
  const show = (scene: Scene) => (morph = headFor(morph, scene));
  const prepare = (scene: Scene) => void renderer.store(scene.make);
  return { draw, show, prepare, fire: pulse.fire };
}

function openGl(canvas: HTMLCanvasElement): WebGL2RenderingContext {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: false });
  if (!gl) throw new Error("no WebGL2");
  return gl;
}

export function startDust(parts: DustParts): Dust {
  const { canvas, environment, grains, isStill } = parts;
  const stop = new AbortController();
  const drawing = createDrawing(parts, createDustRenderer(openGl(canvas), grains, stop.signal));
  let before = 0;
  const loop = createLoop(
    environment,
    (now) => {
      drawing.draw(before ? Math.min((now - before) / 1000, LONGEST_STEP) : 0);
      before = now;
      if (!isStill) loop.wake();
    },
    stop.signal,
  );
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
    stop: () => stop.abort(),
  };
}
