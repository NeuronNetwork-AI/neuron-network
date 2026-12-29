import { fitCanvas } from "../gl/fitCanvas.ts";
import { openGl } from "../gl/openGl.ts";
import { trackResources } from "../gl/resources.ts";
import type { Gl } from "../gl/resources.ts";
import { DRIFT_FRAGMENT } from "../shaders/driftFragment.ts";
import { DRIFT_VERTEX } from "../shaders/driftVertex.ts";
import { createLoop } from "../wakeLoop.ts";
import { createPush } from "./push.ts";

export type BackdropParts = {
  readonly canvas: HTMLCanvasElement;
  readonly grains: number;
  readonly isStill: boolean;
};

export type Backdrop = {
  readonly push: (isPushed: boolean) => void;
  readonly stop: () => void;
};

const GRAIN = 1.3;
const SHARPEST = 1.5;
const FRAME_MS = 32;
const STILL_AT = 8000;

function createDrawing(gl: Gl, { canvas, grains }: BackdropParts, stop: AbortSignal) {
  const resources = trackResources(gl, stop);
  const program = resources.program(DRIFT_VERTEX, DRIFT_FRAGMENT);
  gl.bindVertexArray(resources.vertexArray());
  gl.useProgram(program.handle);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.clearColor(0, 0, 0, 0);
  return (now: number, push: number): void => {
    const pixelRatio = fitCanvas(canvas, Math.min(window.devicePixelRatio, SHARPEST));
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(program.at("uFrame"), canvas.clientWidth, canvas.clientHeight);
    gl.uniform1f(program.at("uTime"), now / 1000);
    gl.uniform1f(program.at("uPush"), push);
    gl.uniform1f(program.at("uGrain"), GRAIN * pixelRatio);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.POINTS, 0, grains);
  };
}

export function startBackdrop(parts: BackdropParts): Backdrop | null {
  const { canvas, isStill } = parts;
  const gl = openGl(canvas);
  if (!gl) return null;
  const stop = new AbortController();
  const draw = createDrawing(gl, parts, stop.signal);
  const push = createPush();
  let drawnAt = -Infinity;
  const loop = createLoop((now) => {
    if (isStill) return draw(STILL_AT, 0);
    if (push.isMoving() || now - drawnAt >= FRAME_MS) {
      draw(now, push.step(Math.min(now - drawnAt, FRAME_MS)));
      drawnAt = now;
    }
    loop.wake();
  }, stop.signal);
  loop.watch(canvas, loop.wake);
  loop.wake();
  return { push: (next) => push.set(Number(next)), stop: () => stop.abort() };
}
