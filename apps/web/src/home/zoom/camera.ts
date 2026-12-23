import { mul, persp, TAN_HALF_VIEW } from "../math/mat4.ts";
import type { Mat4 } from "../math/mat4.ts";
import { clamp } from "../math/scalar.ts";
import type { Vec3 } from "../math/vec3.ts";

export type Framing = {
  readonly widthShare: number;
  readonly heightShare: number;
};

const BESIDE_THE_TEXT: Framing = { widthShare: 0.6, heightShare: 1 };
const BELOW_THE_TEXT: Framing = { widthShare: 1, heightShare: 0.6 };

export function framingFor(isWide: boolean): Framing {
  return isWide ? BESIDE_THE_TEXT : BELOW_THE_TEXT;
}

export function fillDist(framing: Framing, halfW: number, halfH: number, aspect: number): number {
  return Math.max(
    halfH / (TAN_HALF_VIEW * framing.heightShare),
    halfW / (TAN_HALF_VIEW * aspect * framing.widthShare),
  );
}

export type Lens = { readonly aspect: number; readonly near: number; readonly far: number };

export function projection(framing: Framing, { aspect, near, far }: Lens): Mat4 {
  const right = 1 - framing.widthShare;
  const down = framing.heightShare - 1;
  const shift = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, right, down, 0, 1];
  return mul(shift, persp(aspect, near, far));
}

export type Orbit = {
  yawOff: number;
  yawVel: number;
  pitchOff: number;
  pitchVel: number;
};

export function orbitDir(orbit: Orbit, t: number, settled: number, spin = 0): Vec3 {
  const o = (0.22 * Math.sin(t * 0.1) - 0.18 + orbit.yawOff + spin) * (1 - settled);
  const el = 0.32 + orbit.pitchOff * (1 - settled);
  return [Math.sin(o + 0.6) * Math.cos(el), Math.sin(el), Math.cos(o + 0.6) * Math.cos(el)];
}

const PITCH_LOW = -0.5;
const PITCH_HIGH = 0.6;

export function dragOrbit(orbit: Orbit, dx: number, dy: number, dt: number): void {
  orbit.yawOff -= dx * 0.008;
  orbit.pitchOff = clamp(orbit.pitchOff + dy * 0.004, PITCH_LOW, PITCH_HIGH);
  orbit.yawVel = (-dx * 0.008) / dt;
  orbit.pitchVel = (dy * 0.004) / dt;
}

export function coastOrbit(orbit: Orbit, seconds: number): void {
  const k = Math.exp(-seconds * 2.2);
  orbit.yawOff += orbit.yawVel * seconds;
  orbit.yawVel *= k;
  orbit.pitchOff = clamp(orbit.pitchOff + orbit.pitchVel * seconds, PITCH_LOW, PITCH_HIGH);
  orbit.pitchVel *= k;
  orbit.pitchOff *= Math.exp(-seconds * 0.5);
}
