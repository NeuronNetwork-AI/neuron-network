import { clipPoint } from "../math/mat4.ts";
import type { Mat4 } from "../math/mat4.ts";
import { smoothstep } from "../math/scalar.ts";
import type { Gl, Resources } from "../gl/resources.ts";
import { FLARE_FRAGMENT } from "./shaders/flareFragment.ts";
import { FLARE_VERTEX } from "./shaders/flareVertex.ts";

export function sparkStrength(pour: number): number {
  const gathered = smoothstep(0, 0.25, pour);
  return gathered * (1 - smoothstep(0.25, 0.42, pour));
}

export function createSpark(gl: Gl, resources: Resources) {
  const program = resources.program(FLARE_VERTEX, FLARE_FRAGMENT);
  return (vp: Mat4, strength: number): void => {
    if (strength <= 0.002) return;
    const { x, y, w } = clipPoint(vp, [0, 0, 0]);
    const { width, height } = gl.canvas;
    const half = Math.min(width, height) * 0.2;
    gl.useProgram(program.handle);
    gl.uniform2f(program.at("uC"), x / w, y / w);
    gl.uniform2f(program.at("uH"), (2 * half) / width, (2 * half) / height);
    gl.uniform2f(program.at("uPx"), half, half);
    gl.uniform1f(program.at("uI"), strength);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  };
}
