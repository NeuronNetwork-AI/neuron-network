import { createBloom } from "./gl/passes.ts";
import { trackResources } from "./gl/resources.ts";
import type { Gl } from "./gl/resources.ts";
import { keepBloomTargets } from "./gl/targets.ts";
import type { Program } from "./gl/program.ts";
import type { Vec3 } from "./math/vec3.ts";
import type { FrameSize, Lens } from "./scene.ts";
import { DEVELOP_FRAGMENT } from "./shaders/developFragment.ts";
import { GRAIN_FRAGMENT } from "./shaders/grainFragment.ts";
import { GRAIN_VERTEX } from "./shaders/grainVertex.ts";
import { createShapeStore } from "./shapeStore.ts";
import type { ShapeStoreParts, StoredShape } from "./shapeStore.ts";

export type Standing = {
  readonly shape: StoredShape;
  readonly lens: Lens;
  readonly turn: Vec3;
};

export type Moment = {
  readonly from: Standing;
  readonly to: Standing;
  readonly mix: number;
  readonly seconds: number;
  readonly pulse: number;
  readonly frame: FrameSize;
  readonly pixelRatio: number;
};

const FAR = 5;
const LOOK = { exposure: 1.05, bloom: 0.9, widths: [1.4, 1.6, 1.8] } as const;
const GRAIN = 1.25;

function setStanding(gl: Gl, program: Program, side: "A" | "B", standing: Standing): void {
  const { shape, lens, turn } = standing;
  const first = side === "A" ? 0 : 3;
  [shape.place, shape.face, shape.ink].forEach((texture, i) => {
    gl.activeTexture(gl.TEXTURE0 + first + i);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(program.at(`${["uPlace", "uFace", "uInk"][i]}${side}`), first + i);
  });
  gl.uniform4f(program.at(`uLens${side}`), lens.x, lens.y, lens.scale, FAR);
  gl.uniform3f(program.at(`uTurn${side}`), ...turn);
}

function drawGrains(gl: Gl, program: Program, count: number, moment: Moment): void {
  const { from, to, mix, seconds, pulse, frame, pixelRatio } = moment;
  gl.useProgram(program.handle);
  setStanding(gl, program, "A", from);
  setStanding(gl, program, "B", to);
  gl.uniform2f(program.at("uFrame"), frame.width, frame.height);
  const numbers = { uMix: mix, uTime: seconds, uPulse: pulse };
  Object.entries(numbers).forEach(([name, value]) => gl.uniform1f(program.at(name), value));
  gl.uniform1f(program.at("uGrain"), GRAIN * pixelRatio);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.drawArrays(gl.POINTS, 0, count);
  gl.disable(gl.BLEND);
}

export function createDustRenderer(gl: Gl, parts: ShapeStoreParts) {
  const { count, stop } = parts;
  if (!gl.getExtension("EXT_color_buffer_float")) throw new Error("no float drawing");
  const resources = trackResources(gl, stop);
  const grains = resources.program(GRAIN_VERTEX, GRAIN_FRAGMENT);
  const bloom = createBloom(gl, resources, DEVELOP_FRAGMENT);
  const targetsFor = keepBloomTargets(gl, stop);
  const points = resources.vertexArray();
  const draw = (moment: Moment): void => {
    const targets = targetsFor(gl.canvas.width, gl.canvas.height);
    gl.bindVertexArray(points);
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.scene.frame);
    gl.viewport(0, 0, targets.scene.w, targets.scene.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    drawGrains(gl, grains, count, moment);
    bloom(targets, LOOK, () => undefined);
  };
  return { draw, store: createShapeStore(gl, resources, parts) };
}

export type DustRenderer = ReturnType<typeof createDustRenderer>;
