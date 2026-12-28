import { createBloom } from "./gl/passes.ts";
import type { Program } from "./gl/program.ts";
import { trackResources } from "./gl/resources.ts";
import type { Gl } from "./gl/resources.ts";
import { keepBloomTargets } from "./gl/targets.ts";
import { createHeldGrains } from "./heldGrains.ts";
import { setMoment } from "./moment.ts";
import type { Moment } from "./moment.ts";
import { DEVELOP_FRAGMENT } from "./shaders/developFragment.ts";
import { GRAIN_FRAGMENT } from "./shaders/grainFragment.ts";
import { GRAIN_VERTEX } from "./shaders/grainVertex.ts";
import type { ShapeOrder } from "./shapeOrder.ts";
import { createShapeStore } from "./shapeStore.ts";
import type { ShapeStoreParts, StoredShape } from "./shapeStore.ts";

export type DustRenderer = {
  readonly draw: (moment: Moment) => void;
  readonly hold: (moment: Moment) => void;
  readonly store: (order: ShapeOrder) => StoredShape | null;
};

const LOOK = { exposure: 1.05, bloom: 0.9, widths: [1.4, 1.6, 1.8] } as const;
const GRAIN = 1.25;

function drawGrains(gl: Gl, program: Program, count: number, pixelRatio: number): void {
  gl.uniform1f(program.at("uGrain"), GRAIN * pixelRatio);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.drawArrays(gl.POINTS, 0, count);
  gl.disable(gl.BLEND);
}

export function createDustRenderer(gl: Gl, parts: ShapeStoreParts): DustRenderer {
  const { count, stop } = parts;
  if (!gl.getExtension("EXT_color_buffer_float")) throw new Error("no float drawing");
  const resources = trackResources(gl, stop);
  const grains = resources.program(GRAIN_VERTEX, GRAIN_FRAGMENT);
  const bloom = createBloom(gl, resources, DEVELOP_FRAGMENT);
  const targetsFor = keepBloomTargets(gl, stop);
  const held = createHeldGrains(gl, resources, count);
  gl.bindVertexArray(resources.vertexArray());
  const draw = (moment: Moment): void => {
    const targets = targetsFor(gl.canvas.width, gl.canvas.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.scene.frame);
    gl.viewport(0, 0, targets.scene.w, targets.scene.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(grains.handle);
    setMoment(gl, grains, moment, held.shape());
    drawGrains(gl, grains, count, moment.pixelRatio);
    bloom(targets, LOOK, () => undefined);
  };
  return { draw, hold: held.hold, store: createShapeStore(gl, resources, parts) };
}
