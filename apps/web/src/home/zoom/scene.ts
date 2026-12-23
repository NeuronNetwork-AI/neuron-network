import type { Mat4 } from "../math/mat4.ts";
import type { Vec3 } from "../math/vec3.ts";
import type { Framing, Orbit } from "./camera.ts";

export type Box = {
  readonly c: Vec3;
  readonly s: number;
  readonly col: Vec3;
  readonly scale: Vec3;
  readonly a: number;
};

export type Plate = {
  readonly alpha: number;
  readonly sweep: number;
  readonly sweepAmp?: number;
  readonly flip?: number;
  readonly z?: number;
};

export type ChainScene = {
  readonly kind: "chain";
  readonly vp: Mat4;
  readonly boxes: readonly Box[];
  readonly eye: Vec3;
  readonly wave: number;
  readonly iso: number;
  readonly dist: number;
  readonly u: number;
  readonly confirmed: number;
};

export type BlockScene = {
  readonly kind: "block";
  readonly vp: Mat4;
  readonly boxes: readonly Box[];
};

export type StepScene = {
  readonly kind: "step";
  readonly vp: Mat4;
  readonly look: Vec3;
  readonly slab: Box | null;
  readonly plate: Plate;
};

export type Scene = ChainScene | BlockScene | StepScene;

export type SceneMoment = {
  readonly now: number;
  readonly aspect: number;
  readonly framing: Framing;
  readonly orbit: Orbit;
  readonly plateDim: number;
  readonly calm: number;
};

export function sweepAt(t: number): number {
  return ((t * 0.18) % 1.3) - 0.15;
}
