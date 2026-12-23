import type { Mat4 } from "../math/mat4.ts";
import { TAN_HALF_VIEW } from "../math/mat4.ts";
import type { Vec3 } from "../math/vec3.ts";
import type { Program } from "../gl/program.ts";
import type { Gl } from "../gl/resources.ts";
import type { Placed } from "../points/placer.ts";
import type { Cloud } from "./clouds.ts";

export type CloudShot = {
  readonly kind: 0 | 1;
  readonly vp: Mat4;
  readonly eye: Vec3;
  readonly nucleus: Vec3;
  readonly isHdr: boolean;
  readonly k: number;
  readonly size: number;
  readonly alpha: number;
  readonly t: number;
  readonly near: number;
  readonly expand: number;
  readonly wave: number;
  readonly target: number;
  readonly iso: number;
  readonly asm: number;
  readonly pulse: number;
  readonly placed: Placed | null;
};

function setCamera(gl: Gl, program: Program, cloud: Cloud, shot: CloudShot): void {
  gl.uniformMatrix4fv(program.at("uVP"), false, shot.vp);
  gl.uniform3f(program.at("uEye"), ...shot.eye);
  gl.uniform3f(program.at("uNucOff"), ...shot.nucleus);
  gl.uniform1f(program.at("uPx"), gl.canvas.height / (2 * TAN_HALF_VIEW));
  gl.uniform1f(program.at("uAlpha"), shot.alpha * cloud.gain * (shot.isHdr ? 1.5 : 1));
  gl.uniform1f(program.at("uMaxPx"), 9 * Math.min(window.devicePixelRatio || 1, 2));
}

function setMotion(gl: Gl, program: Program, shot: CloudShot): void {
  const { placed } = shot;
  const uniforms: Readonly<Record<string, number>> = {
    uK: shot.k,
    uSize: shot.size,
    uTime: shot.t,
    uKind: shot.kind,
    uExpand: shot.expand,
    uWave: shot.wave,
    uTarget: shot.target,
    uIso: shot.iso,
    uNear: shot.near,
    uAsm: shot.asm,
    uPulse: shot.pulse,
    uFront: placed ? placed.front : 1e9,
    uSpan: placed ? placed.span : 1,
    uBoost: placed ? placed.boost : 1,
  };
  Object.entries(uniforms).forEach(([name, value]) => gl.uniform1f(program.at(name), value));
}

export function drawCloud(gl: Gl, program: Program, cloud: Cloud | null, shot: CloudShot): void {
  if (!cloud) return;
  gl.useProgram(program.handle);
  setCamera(gl, program, cloud, shot);
  setMotion(gl, program, shot);
  gl.bindVertexArray(cloud.array);
  gl.drawArrays(gl.POINTS, 0, cloud.count);
}
