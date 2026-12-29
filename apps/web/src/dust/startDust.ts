import { createDrawing } from "./drawing.ts";
import type { DrawingParts } from "./drawing.ts";
import { createDustRenderer } from "./dustRenderer.ts";
import { openGl } from "./gl/openGl.ts";
import type { Scene } from "./scene.ts";
import { createLoop } from "./wakeLoop.ts";

export type DustParts = DrawingParts & { readonly grains: number };

export type Dust = {
  readonly show: (scene: Scene) => void;
  readonly prepare: (scene: Scene) => void;
  readonly fire: () => void;
  readonly rest: (isResting: boolean) => void;
  readonly stop: () => void;
};

const LONGEST_STEP = 0.05;

export function startDust(parts: DustParts): Dust | null {
  const { canvas, grains, isStill } = parts;
  const gl = openGl(canvas);
  if (!gl) return null;
  const stop = new AbortController();
  const refresh = (): void => (loop.isOnScreen() ? loop.wake() : drawing.settle());
  const renderer = createDustRenderer(gl, { count: grains, stop: stop.signal, onArrival: refresh });
  const drawing = createDrawing(parts, renderer);
  let before = 0;
  const loop = createLoop((now) => {
    drawing.draw(before ? Math.min((now - before) / 1000, LONGEST_STEP) : 0);
    before = now;
    if (!isStill) loop.wake();
  }, stop.signal);
  loop.watch(canvas, () => {
    before = 0;
    refresh();
  });
  loop.wake();
  return {
    show: (scene) => {
      drawing.show(scene);
      refresh();
    },
    prepare: drawing.prepare,
    fire: drawing.fire,
    rest: loop.rest,
    stop: () => stop.abort(),
  };
}
